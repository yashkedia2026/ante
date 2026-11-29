package arcade

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/lib/pq"
)

type rejection struct{ msg string }

func (e rejection) Error() string { return e.msg }
func refuse(s string) error       { return rejection{s} }

type round struct {
	Game    string    `json:"game"`
	Dice    *diceHand `json:"dice,omitempty"`
	ID      string    `json:"id"`
	Pattern string    `json:"pattern"`
	House   string    `json:"house"`
	Stake   int64     `json:"stake"`
	Gross   int64     `json:"gross"`
	Flips   string    `json:"flips"`
	Version int       `json:"version"`
	Status  string    `json:"status"`
	Paid    int64     `json:"paid"`
	Created time.Time `json:"created"`
	Cash    int64     `json:"cash"`
	Net     int64     `json:"net"`
}

const roundFields = "id,pattern,house_pattern,stake,gross,flips,version,status,paid,created_at,game,locked_die,rolled_dice"

type scanner interface{ Scan(...any) error }

func readRound(s scanner) (round, error) {
	var r round
	var face int64
	var rolled pq.Int64Array
	err := s.Scan(&r.ID, &r.Pattern, &r.House, &r.Stake, &r.Gross, &r.Flips, &r.Version, &r.Status, &r.Paid, &r.Created, &r.Game, &face, &rolled)
	if err != nil {
		return r, err
	}
	if r.Game == diceGame {
		r.Dice = &diceHand{dicePrice: priceDie(face, r.Stake), Rolled: rolled}
		if len(rolled) == 2 {
			r.Dice.Total = face + rolled[0] + rolled[1]
		}
	}
	if r.Status == "active" && r.Game != diceGame {
		r.Cash = cashValue(r.Pattern, r.Flips, r.Gross)
	} else if r.Status != "active" {
		r.Net = r.Paid - r.Stake
	}
	return r, err
}

type quote struct {
	ID         string    `json:"id"`
	Pattern    string    `json:"pattern"`
	House      string    `json:"house"`
	Stake      int64     `json:"stake"`
	Gross      int64     `json:"gross"`
	Profit     int64     `json:"profit"`
	OneIn      int64     `json:"oneIn"`
	Multiplier string    `json:"multiplier"`
	Expires    time.Time `json:"expires"`
}
type action struct {
	Die     int64  `json:"die,omitempty"`
	Kind    string `json:"kind"`
	Quote   string `json:"quote"`
	Round   string `json:"round"`
	Version int    `json:"version"`
	Limit   int64  `json:"limit"`
}

// Each row is a balanced transfer, with both pocket changes in the same transaction.
func transfer(tx *sql.Tx, from, to string, amount int64, reason, ref string) error {
	if amount == 0 {
		return nil
	}
	if amount < 0 {
		return errors.New("negative transfer")
	}
	res, err := tx.Exec("UPDATE pockets SET balance=balance-$1 WHERE id=$2 AND balance >= $1", amount, from)
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != 1 {
		return refuse("Insufficient available points.")
	}
	if _, err = tx.Exec("UPDATE pockets SET balance=balance+$1 WHERE id=$2", amount, to); err != nil {
		return err
	}
	_, err = tx.Exec("INSERT INTO ledger(source,destination,amount,reason,reference) VALUES($1,$2,$3,$4,$5)", from, to, amount, reason, ref)
	return err
}

func lockPlayer(tx *sql.Tx, id string) error {
	var v string
	return tx.QueryRow("SELECT id FROM players WHERE id=$1 FOR UPDATE", id).Scan(&v)
}
func today(tx *sql.Tx, id string) (loss, limit int64, err error) {
	err = tx.QueryRow(`SELECT COALESCE((SELECT SUM(stake-paid) FROM rounds WHERE player_id=$1 AND status<>'active' AND settled_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'),0),
	CASE WHEN limit_day=(now() AT TIME ZONE 'UTC')::date THEN loss_limit ELSE 100000 END FROM players WHERE id=$1`, id).Scan(&loss, &limit)
	return
}
func place(tx *sql.Tx, id string, a action) error {
	var pattern, house string
	var stake, gross int64
	var err error
	game := "penney-table"
	if a.Die != 0 {
		if a.Die < 1 || a.Die > 6 {
			return refuse("Choose one of the three offered dice.")
		}
		game = diceGame
		err = tx.QueryRow("DELETE FROM dice_deals WHERE id=$1 AND player_id=$2 AND expires_at>now() AND $3=ANY(faces) RETURNING stake", a.Quote, id, a.Die).Scan(&stake)
		gross = priceDie(a.Die, stake).Gross
	} else {
		err = tx.QueryRow("DELETE FROM quotes WHERE id=$1 AND player_id=$2 AND expires_at>now() AND rules_version=1 RETURNING pattern,stake,gross", a.Quote, id).Scan(&pattern, &stake, &gross)
		house = rules[pattern].House
	}
	if errors.Is(err, sql.ErrNoRows) {
		return refuse("This price expired. Refresh the bet slip.")
	}
	if err != nil {
		return err
	}
	var live bool
	if err = tx.QueryRow("SELECT EXISTS(SELECT 1 FROM rounds WHERE player_id=$1 AND status='active')", id).Scan(&live); err != nil {
		return err
	}
	if live {
		return refuse("Finish your active round first.")
	}
	loss, limit, err := today(tx, id)
	if err != nil {
		return err
	}
	if loss+stake > limit {
		return refuse("This bet would exceed your daily loss limit.")
	}
	rid, err := randomID(16)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("INSERT INTO pockets(id,balance) VALUES($1,0)", rid); err != nil {
		return err
	}
	if err = transfer(tx, id, "house", stake, "stake", rid); err != nil {
		return err
	}
	if err = transfer(tx, "house", rid, gross, "reserve", rid); err != nil {
		return err
	}
	_, err = tx.Exec("INSERT INTO rounds(id,player_id,pattern,house_pattern,stake,gross,rules_version,game,locked_die) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8)", rid, id, pattern, house, stake, gross, game, a.Die)
	return err
}
func play(tx *sql.Tx, id string, a action) error {
	r, err := readRound(tx.QueryRow("SELECT "+roundFields+" FROM rounds WHERE id=$1 AND player_id=$2 FOR UPDATE", a.Round, id))
	if errors.Is(err, sql.ErrNoRows) {
		return refuse("Round unavailable.")
	}
	if err != nil {
		return err
	}
	if r.Status != "active" || r.Version != a.Version {
		return refuse("The table has moved on. Your current round has been restored.")
	}
	if (r.Game == diceGame) != (a.Kind == "roll") {
		return refuse("That action belongs to a different game.")
	}
	rolled := pq.Int64Array{}
	switch a.Kind {
	case "roll":
		first, e := rollDie()
		if e != nil {
			return e
		}
		second, e := rollDie()
		if e != nil {
			return e
		}
		rolled = pq.Int64Array{first, second}
		r.Status = "lost"
		if r.Dice.Face+first+second == target {
			r.Status = "won"
			r.Paid = r.Gross
		}
	case "cash":
		if len(r.Flips) == 0 || r.Cash <= 0 {
			return refuse("There is no cash-out offer on this flip.")
		}
		r.Status = "cashed"
		r.Paid = r.Cash
	case "flip":
		flip, err := flipCoin()
		if err != nil {
			return err
		}
		r.Flips += flip
		if strings.HasSuffix(r.Flips, r.Pattern) {
			r.Status = "won"
			r.Paid = r.Gross
		} else if strings.HasSuffix(r.Flips, r.House) {
			r.Status = "lost"
		}
	}
	if r.Status != "active" {
		if err = transfer(tx, r.ID, id, r.Paid, "payout", r.ID); err != nil {
			return err
		}
		if err = transfer(tx, r.ID, "house", r.Gross-r.Paid, "release", r.ID); err != nil {
			return err
		}
	}
	_, err = tx.Exec("UPDATE rounds SET status=$1,paid=$2,flips=$3,rolled_dice=$5,version=version+1,settled_at=CASE WHEN $1='active' THEN NULL ELSE now() END WHERE id=$4", r.Status, r.Paid, r.Flips, r.ID, rolled)
	return err
}
func perform(tx *sql.Tx, id string, a action) error {
	switch a.Kind {
	case "place":
		return place(tx, id, a)
	case "cash", "flip", "roll":
		return play(tx, id, a)
	case "refill":
		res, err := tx.Exec("UPDATE players SET refilled_on=(now() AT TIME ZONE 'UTC')::date WHERE id=$1 AND refilled_on IS DISTINCT FROM (now() AT TIME ZONE 'UTC')::date", id)
		if err != nil {
			return err
		}
		n, err := res.RowsAffected()
		if err != nil {
			return err
		}
		if n == 0 {
			return refuse("Your next refill is available tomorrow at 00:00 UTC.")
		}
		return transfer(tx, "demo-credits", id, 100000, "refill", id)
	case "limit":
		_, limit, err := today(tx, id)
		if err != nil {
			return err
		}
		if a.Limit < 0 || a.Limit > limit/100 {
			return refuse("Choose a limit at or below your current daily limit.")
		}
		_, err = tx.Exec("UPDATE players SET limit_day=(now() AT TIME ZONE 'UTC')::date,loss_limit=$1 WHERE id=$2", a.Limit*100, id)
		return err
	default:
		return refuse("Unknown table action.")
	}
}

type entry struct {
	Reason  string    `json:"reason"`
	Amount  int64     `json:"amount"`
	Created time.Time `json:"created"`
}

func snapshot(tx *sql.Tx, id string) (map[string]any, error) {
	var balance int64
	var refill bool
	err := tx.QueryRow("SELECT balance,refilled_on IS DISTINCT FROM (now() AT TIME ZONE 'UTC')::date FROM players JOIN pockets USING(id) WHERE id=$1", id).Scan(&balance, &refill)
	if err != nil {
		return nil, err
	}
	loss, limit, err := today(tx, id)
	if err != nil {
		return nil, err
	}
	rows, err := tx.Query("SELECT "+roundFields+" FROM rounds WHERE player_id=$1 ORDER BY created_at DESC LIMIT 35", id)
	if err != nil {
		return nil, err
	}
	history := []round{}
	var active *round
	for rows.Next() {
		r, e := readRound(rows)
		if e != nil {
			rows.Close()
			return nil, e
		}
		if r.Status == "active" {
			active = &r
		} else {
			history = append(history, r)
		}
	}
	if err = rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()
	rows, err = tx.Query("SELECT reason,CASE WHEN destination=$1 THEN amount ELSE -amount END,created_at FROM ledger WHERE source=$1 OR destination=$1 ORDER BY id DESC LIMIT 35", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := []entry{}
	for rows.Next() {
		var e entry
		if err = rows.Scan(&e.Reason, &e.Amount, &e.Created); err != nil {
			return nil, err
		}
		entries = append(entries, e)
	}
	return map[string]any{"balance": balance, "refill": refill, "loss": loss, "limit": limit, "active": active, "history": history, "entries": entries, "rules": rules}, rows.Err()
}
func reconcile(db *sql.DB) error {
	var n int
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	err := db.QueryRowContext(ctx, `WITH movements AS (SELECT source AS id,-amount AS delta FROM ledger UNION ALL SELECT destination,amount FROM ledger), totals AS (SELECT id,sum(delta) AS total FROM movements GROUP BY id)
	SELECT count(*) FROM pockets p LEFT JOIN totals t USING(id) LEFT JOIN rounds r USING(id) WHERE p.balance<>p.opening+COALESCE(t.total,0) OR (r.id IS NOT NULL AND p.balance<>CASE WHEN r.status='active' THEN r.gross ELSE 0 END)`).Scan(&n)
	if err != nil {
		return err
	}
	if n != 0 {
		return fmt.Errorf("%d inconsistent wallet or reserve balances", n)
	}
	return nil
}
