package arcade

import (
	"database/sql"
	"encoding/json"
	"os"
	"slices"
	"strings"
	"testing"
)

func TestBlackjackRules(t *testing.T) {
	// Fixture order is player, dealer, player, dealer, then draws. Card 0 is an ace.
	tests := []struct {
		name        string
		cards       []byte
		moves       []string
		stake, paid int64
		results     []string
		dealerCards int
	}{
		{"natural", []byte{0, 2, 12, 6}, nil, 100, 250, []string{"blackjack"}, 2},
		{"both naturals", []byte{0, 9, 9, 0}, nil, 100, 100, []string{"push"}, 2},
		{"dealer natural", []byte{9, 0, 8, 10}, nil, 100, 0, []string{"lost"}, 2},
		{"stand soft 17", []byte{9, 0, 7, 5}, []string{"stand"}, 100, 200, []string{"won"}, 2},
		{"hit to 21 then push", []byte{5, 9, 4, 5, 9, 4}, []string{"hit"}, 100, 100, []string{"push"}, 3},
		{"two aces hit soft 21", []byte{0, 9, 13, 6, 8, 12}, []string{"hit"}, 100, 200, []string{"won"}, 2},
		{"bust before dealer draws", []byte{9, 1, 5, 2, 9}, []string{"hit"}, 100, 0, []string{"bust"}, 2},
		{"double draws once", []byte{4, 8, 5, 7, 9}, []string{"double"}, 200, 400, []string{"won"}, 2},
		{"split aces pay even money", []byte{0, 9, 13, 7, 9, 6}, []string{"split"}, 200, 300, []string{"won", "push"}, 2},
		{"split and double independent hands", []byte{7, 9, 7, 6, 2, 9, 9}, []string{"split", "double", "stand"}, 300, 600, []string{"won", "won"}, 2},
		{"dealer bust", []byte{7, 9, 8, 5, 8}, []string{"stand"}, 100, 200, []string{"won"}, 3},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			b := dealBlackjack(tc.cards, 100)
			for _, m := range tc.moves {
				if !slices.Contains(b.moves(), m) {
					t.Fatalf("unavailable move %s", m)
				}
				if err := b.move(m); err != nil {
					t.Fatal(err)
				}
			}
			r := round{Stake: tc.stake, Status: "active"}
			b.settle(&r)
			if r.Status == "active" || r.Paid != tc.paid || len(b.Dealer) != tc.dealerCards || len(b.moves()) != 0 {
				t.Fatalf("status=%s paid=%d dealer=%v moves=%v", r.Status, r.Paid, b.Dealer, b.moves())
			}
			for i, want := range tc.results {
				if b.Hands[i].Result != want {
					t.Errorf("hand %d: got %s want %s", i, b.Hands[i].Result, want)
				}
			}
		})
	}
}
func TestBlackjackShoeAndProjection(t *testing.T) {
	b, err := newBlackjack(100)
	if err != nil {
		t.Fatal(err)
	}
	var count [52]int
	for _, card := range b.Shoe {
		count[card]++
	}
	for _, card := range append(slices.Clone(b.Hands[0].Cards), b.Dealer...) {
		count[card]++
	}
	for _, n := range count {
		if n != 6 {
			t.Fatal("invalid six-deck shoe")
		}
	}
	b = dealBlackjack([]byte{7, 9, 7, 6, 2, 4, 2}, 100)
	v := b.view()
	data, err := json.Marshal(round{cards: b, Blackjack: v})
	if err != nil || len(v.Dealer) != 1 || !v.Hidden || v.DealerTotal != 10 || strings.Contains(strings.ToLower(string(data)), "shoe") {
		t.Fatalf("invalid projection %s", data)
	}
	if err := b.move("split"); err != nil {
		t.Fatal(err)
	}
	if slices.Contains(b.moves(), "split") {
		t.Fatal("split twice")
	}
	if err := b.move("hit"); err != nil {
		t.Fatal(err)
	}
	if slices.Contains(b.moves(), "double") {
		t.Fatal("late double")
	}
	if total, soft := countCards([]int{0, 13, 22, 8}); total != 21 || soft {
		t.Fatalf("expected hard 21, got %d soft=%t", total, soft)
	}
}

// Insert a known deal in a rolled-back transaction to verify a split with two doubles.
func TestBlackjackSplitWallet(t *testing.T) {
	dsn := os.Getenv("ANTE_QA_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	id, err := randomID(16)
	if err != nil {
		t.Fatal(err)
	}
	rid, err := randomID(16)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec("INSERT INTO pockets(id,balance) VALUES($1,0),($2,0)", id, rid); err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec("INSERT INTO players(id,session_hash,expires_at) VALUES($1,$1,now()+interval '1 day')", id); err != nil {
		t.Fatal(err)
	}
	if err = transfer(tx, "demo-credits", id, 10000, "welcome", id); err != nil {
		t.Fatal(err)
	}
	if err = fundRound(tx, id, rid, 100, 250); err != nil {
		t.Fatal(err)
	}
	b := dealBlackjack([]byte{7, 9, 7, 6, 2, 1, 9, 9}, 100)
	raw, err := json.Marshal(b)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = tx.Exec("INSERT INTO rounds(id,player_id,pattern,house_pattern,stake,gross,rules_version,game,blackjack_state) VALUES($1,$2,'','',100,250,1,'blackjack',$3)", rid, id, raw); err != nil {
		t.Fatal(err)
	}
	for version, kind := range []string{"split", "double", "double"} {
		if err = perform(tx, id, action{Kind: kind, Round: rid, Version: version}); err != nil {
			t.Fatal(err)
		}
	}
	state, err := snapshot(tx, id)
	if err != nil {
		t.Fatal(err)
	}
	receipt := state["history"].([]round)[0]
	if receipt.Stake != 400 || receipt.Paid != 800 || state["balance"].(int64) != 10400 || receipt.Status != "won" {
		t.Fatalf("wrong split settlement stake=%d paid=%d balance=%d", receipt.Stake, receipt.Paid, state["balance"])
	}
	var reserve int64
	if err = tx.QueryRow("SELECT balance FROM pockets WHERE id=$1", rid).Scan(&reserve); err != nil || reserve != 0 {
		t.Fatalf("reserve=%d err=%v", reserve, err)
	}
}
