package arcade

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/lib/pq"
)

const diceGame = "lock-roll"
const target = 12

type dicePrice struct {
	Face       int64  `json:"face"`
	Need       int64  `json:"need"`
	Chance     string `json:"chance"`
	Multiplier string `json:"multiplier"`
	Gross      int64  `json:"gross"`
}
type diceDecision struct {
	Need        int64  `json:"need"`
	Chance      string `json:"chance"`
	Cash        int64  `json:"cash"`
	ExtraStake  int64  `json:"extraStake"`
	DoubleGross int64  `json:"doubleGross"`
}
type diceHand struct {
	Staged   bool          `json:"staged,omitempty"`
	Decision *diceDecision `json:"decision,omitempty"`
	dicePrice
	Rolled []int64 `json:"rolled"`
	Total  int64   `json:"total,omitempty"`
}
type diceOffer struct {
	ID      string      `json:"id"`
	Stake   int64       `json:"stake"`
	Options []dicePrice `json:"options"`
	Expires time.Time   `json:"expires"`
}

func priceDie(face, stake int64) dicePrice {
	need := int64(target) - face
	ways := need - 1
	if need > 7 {
		ways = 13 - need
	}
	prob := big.NewRat(ways, 36)
	chance := fmt.Sprintf("%s in %s", prob.Num(), prob.Denom())
	mult := big.NewRat(96*36, 100*ways).FloatString(3)
	return dicePrice{face, need, chance, strings.TrimRight(strings.TrimRight(mult, "0"), "."), stake * 96 * 36 / (100 * ways)}
}

// One of six final faces pays the locked prize. Added points buy a separate
// one-in-six wager at the table's 96% return, rounded down in wallet units.
func quoteFinalDie(face, first, stake, gross int64) *diceDecision {
	need := target - face - first
	if need < 1 || need > 6 {
		return nil
	}
	return &diceDecision{Need: need, Chance: "1 in 6", Cash: gross / 6, ExtraStake: stake, DoubleGross: gross + stake*6*96/100}
}

func placeDice(tx *sql.Tx, player string, a action) error {
	if a.Die < 1 || a.Die > 6 {
		return refuse("Choose one of the three offered dice.")
	}
	var stake int64
	err := tx.QueryRow(`DELETE FROM dice_deals WHERE id=$1 AND player_id=$2 AND expires_at>now() AND $3=ANY(faces) RETURNING stake`, a.Quote, player, a.Die).Scan(&stake)
	if errors.Is(err, sql.ErrNoRows) {
		return refuse("This price expired. Refresh the bet slip.")
	}
	if err != nil {
		return err
	}
	gross := priceDie(a.Die, stake).Gross
	rid, err := openRound(tx, player, stake, gross)
	if err != nil {
		return err
	}
	rulesVersion := 1
	if a.Kind == "dice-place" {
		rulesVersion = 2
	}
	_, err = tx.Exec(`INSERT INTO rounds(id,player_id,pattern,house_pattern,stake,gross,rules_version,game,locked_die)
		VALUES($1,$2,'','',$3,$4,$5,$6,$7)`, rid, player, stake, gross, rulesVersion, diceGame, a.Die)
	if err != nil || rulesVersion == 1 {
		return err
	}
	first, err := rollDie()
	if err != nil {
		return err
	}
	r := round{ID: rid, Gross: gross, Status: "active"}
	if quoteFinalDie(a.Die, first, stake, gross) == nil {
		r.Status = "lost"
	}
	return saveRound(tx, player, r, pq.Int64Array{first})
}

func playDice(tx *sql.Tx, player string, r round, kind string) error {
	d := r.Dice
	rolled := d.Rolled
	if d.Staged {
		q := d.Decision
		if q == nil {
			return refuse("There is no final roll available.")
		}
		switch kind {
		case "cash":
			r.Status, r.Paid = "cashed", q.Cash
			return saveRound(tx, player, r, rolled)
		case "double":
			if err := checkExposure(tx, player, r.Stake+q.ExtraStake); err != nil {
				return err
			}
			if err := fundRound(tx, player, r.ID, q.ExtraStake, q.DoubleGross-r.Gross); err != nil {
				return err
			}
			r.Stake += q.ExtraStake
			r.Gross = q.DoubleGross
			if _, err := tx.Exec("UPDATE rounds SET stake=$1,gross=$2 WHERE id=$3", r.Stake, r.Gross, r.ID); err != nil {
				return err
			}
		case "roll":
			// The existing stake already funds this roll.
		default:
			return refuse("Choose cash out, roll, or double.")
		}
	} else if kind != "roll" {
		return refuse("Roll the dice to finish this round.")
	}
	for len(rolled) < 2 {
		die, err := rollDie()
		if err != nil {
			return err
		}
		rolled = append(rolled, die)
	}
	r.Status = "lost"
	if d.Face+rolled[0]+rolled[1] == target {
		r.Status, r.Paid = "won", r.Gross
	}
	return saveRound(tx, player, r, rolled)
}

func rollDie() (int64, error) {
	n, err := rand.Int(rand.Reader, big.NewInt(6))
	if err != nil {
		return 0, err
	}
	return n.Int64() + 1, nil
}
func dealFaces() ([]int64, error) {
	faces := make([]int64, 0, 3)
	var seen [7]bool
	for len(faces) < 3 {
		f, err := rollDie()
		if err != nil {
			return nil, err
		}
		if !seen[f] {
			faces = append(faces, f)
			seen[f] = true
		}
	}
	return faces, nil
}
func offerDice(tx *sql.Tx, player string, stake int64) (diceOffer, error) {
	var o diceOffer
	var faces pq.Int64Array
	err := tx.QueryRow("SELECT id,faces,stake,expires_at FROM dice_deals WHERE player_id=$1", player).Scan(&o.ID, &faces, &o.Stake, &o.Expires)
	if errors.Is(err, sql.ErrNoRows) {
		faces, err = dealFaces()
	}
	if err != nil {
		return o, err
	}
	if o.Stake != stake || time.Until(o.Expires) < 15*time.Second {
		o.ID, err = randomID(16)
		if err != nil {
			return o, err
		}
		o.Stake = stake
		o.Expires = time.Now().UTC().Truncate(time.Microsecond).Add(2 * time.Minute)
		_, err = tx.Exec(`INSERT INTO dice_deals(player_id,id,faces,stake,expires_at) VALUES($1,$2,$3,$4,$5)
		ON CONFLICT(player_id) DO UPDATE SET id=excluded.id,stake=excluded.stake,expires_at=excluded.expires_at`, player, o.ID, faces, stake, o.Expires)
		if err != nil {
			return o, err
		}
	}
	o.Expires = o.Expires.UTC()
	for _, face := range faces {
		o.Options = append(o.Options, priceDie(face, stake))
	}
	return o, nil
}
