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
type diceHand struct {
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
