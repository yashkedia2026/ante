package arcade

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"math/big"
)

const andarGame = "andar-bahar"

type andarHand struct {
	Middle int    `json:"middle"`
	Side   string `json:"side"`
	Drawn  []int  `json:"drawn"`
	Winner string `json:"winner,omitempty"`
}
type andarPrice struct {
	Side       string `json:"side"`
	Chance     string `json:"chance"`
	Multiplier string `json:"multiplier"`
	Gross      int64  `json:"gross"`
}
type andarOffer struct {
	ID      string       `json:"id"`
	Middle  int          `json:"middle"`
	Stake   int64        `json:"stake"`
	Options []andarPrice `json:"options"`
}

func andarTerms(side string, stake int64) (andarPrice, error) {
	// Of C(51,3) possible matching-position triples, 10,725 have an odd minimum.
	switch side {
	case "Andar":
		return andarPrice{side, "51.50%", "1.90", stake * 19 / 10}, nil
	case "Bahar":
		return andarPrice{side, "48.50%", "2.00", stake * 2}, nil
	default:
		return andarPrice{}, refuse("Choose Andar or Bahar.")
	}
}
func offerAndar(tx *sql.Tx, player string, stake int64) (andarOffer, error) {
	var o andarOffer
	err := tx.QueryRow("SELECT id,middle,stake FROM andar_offers WHERE player_id=$1", player).Scan(&o.ID, &o.Middle, &o.Stake)
	if errors.Is(err, sql.ErrNoRows) {
		n, e := rand.Int(rand.Reader, big.NewInt(52))
		if e != nil {
			return o, e
		}
		o.Middle = int(n.Int64())
	} else if err != nil {
		return o, err
	}
	if o.Stake != stake {
		o.ID, err = randomID(16)
		if err != nil {
			return o, err
		}
		o.Stake = stake
		_, err = tx.Exec(`INSERT INTO andar_offers(player_id,id,middle,stake) VALUES($1,$2,$3,$4)
			ON CONFLICT(player_id) DO UPDATE SET id=excluded.id,stake=excluded.stake`, player, o.ID, o.Middle, stake)
		if err != nil {
			return o, err
		}
	}
	for _, side := range []string{"Andar", "Bahar"} {
		price, _ := andarTerms(side, stake)
		o.Options = append(o.Options, price)
	}
	return o, nil
}
func placeAndar(tx *sql.Tx, player string, a action) error {
	var middle int
	var stake int64
	err := tx.QueryRow("DELETE FROM andar_offers WHERE player_id=$1 AND id=$2 RETURNING middle,stake", player, a.Quote).Scan(&middle, &stake)
	if errors.Is(err, sql.ErrNoRows) {
		return refuse("This offer has changed. Check the current bet slip.")
	}
	if err != nil {
		return err
	}
	price, err := andarTerms(a.Side, stake)
	if err != nil {
		return err
	}
	id, err := openRound(tx, player, stake, price.Gross)
	if err != nil {
		return err
	}
	hand := andarHand{Middle: middle, Side: a.Side, Drawn: []int{}}
	stored, err := json.Marshal(hand)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO rounds(id,player_id,pattern,house_pattern,stake,gross,rules_version,game,andar_bahar_state)
		VALUES($1,$2,'','',$3,$4,1,$5,$6)`, id, player, stake, price.Gross, andarGame, stored)
	return err
}
func (h *andarHand) remaining() []int {
	var seen [52]bool
	seen[h.Middle] = true
	for _, card := range h.Drawn {
		seen[card] = true
	}
	cards := make([]int, 0, 51-len(h.Drawn))
	for card, used := range seen {
		if !used {
			cards = append(cards, card)
		}
	}
	return cards
}
func (h *andarHand) reveal(card int) {
	h.Drawn = append(h.Drawn, card)
	if card%13 == h.Middle%13 {
		h.Winner = "Andar"
		if len(h.Drawn)%2 == 0 {
			h.Winner = "Bahar"
		}
	}
}
func playAndar(tx *sql.Tx, player string, r round, kind string) error {
	if kind != "andar-next" {
		return refuse("Choose a card action for this table.")
	}
	hand := r.AndarBahar
	deck := hand.remaining()
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(deck))))
	if err != nil {
		return err
	}
	hand.reveal(deck[int(n.Int64())])
	if hand.Winner != "" {
		r.Status = "lost"
		if hand.Side == hand.Winner {
			r.Status = "won"
			r.Paid = r.Gross
		}
	}
	stored, err := json.Marshal(hand)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("UPDATE rounds SET andar_bahar_state=$1 WHERE id=$2", stored, r.ID); err != nil {
		return err
	}
	return saveRound(tx, player, r, nil)
}
