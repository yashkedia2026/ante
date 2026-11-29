package arcade

import (
	"database/sql"
	"os"
	"testing"
)

func TestDicePrices(t *testing.T) {
	for face := int64(1); face <= 6; face++ {
		var wins int64
		for a := int64(1); a <= 6; a++ {
			for b := int64(1); b <= 6; b++ {
				if face+a+b == target {
					wins++
				}
			}
		}
		for _, stake := range []int64{100, 2500, 10000, 50000} {
			p := priceDie(face, stake)
			if p.Need != target-face || p.Gross != stake*96*36/(wins*100) {
				t.Fatalf("incorrect quote: %+v", p)
			}
		}
	}
	for face, want := range map[int64]string{1: "17.28", 2: "11.52", 3: "8.64", 4: "6.912", 5: "5.76", 6: "6.912"} {
		if got := priceDie(face, 100).Multiplier; got != want {
			t.Fatalf("face %d: %s", face, got)
		}
	}
}

func TestFinalDieOffers(t *testing.T) {
	for face := int64(1); face <= 6; face++ {
		for _, stake := range []int64{100, 1700, 2500, 50000} {
			gross := priceDie(face, stake).Gross
			var cashAcrossFirstRolls int64
			for first := int64(1); first <= 6; first++ {
				var winningFaces []int64
				for last := int64(1); last <= 6; last++ {
					if face+first+last == 12 {
						winningFaces = append(winningFaces, last)
					}
				}
				q := quoteFinalDie(face, first, stake, gross)
				if len(winningFaces) == 0 {
					if q != nil {
						t.Fatalf("unreachable target offered after %d + %d", face, first)
					}
					continue
				}
				if q == nil || q.Need != winningFaces[0] || q.Chance != "1 in 6" || q.Cash != gross/6 || q.ExtraStake != stake || q.DoubleGross != gross+stake*576/100 {
					t.Fatalf("incorrect final offer after %d + %d: %+v", face, first, q)
				}
				cashAcrossFirstRolls += q.Cash
			}
			if cashAcrossFirstRolls > 6*stake*96/100 || 6*stake*96/100-cashAcrossFirstRolls > 6 {
				t.Fatalf("cash-out return exceeds rounding tolerance, face=%d stake=%d", face, stake)
			}
		}
	}
}

func TestDiceFinalWallet(t *testing.T) {
	dsn := os.Getenv("ANTE_QA_DATABASE_URL")
	if dsn == "" {
		t.Skip("requires disposable PostgreSQL")
	}
	db, err := sql.Open("postgres", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, kind := range []string{"cash", "roll", "double", "limited", "insufficient"} {
		t.Run(kind, func(t *testing.T) {
			tx, err := db.Begin()
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			id, err := randomID(16)
			if err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec("INSERT INTO pockets(id,balance) VALUES($1,0)", id); err != nil {
				t.Fatal(err)
			}
			if _, err := tx.Exec("INSERT INTO players(id,session_hash,expires_at) VALUES($1,$1,now()+interval '1 day')", id); err != nil {
				t.Fatal(err)
			}
			funds := int64(10000)
			if kind == "insufficient" {
				funds = 3000
			}
			if err := transfer(tx, "demo-credits", id, funds, "welcome", id); err != nil {
				t.Fatal(err)
			}
			if kind == "limited" {
				if err := perform(tx, id, action{Kind: "limit", Limit: 25}); err != nil {
					t.Fatal(err)
				}
			}
			// A locked five can reach 12 after every possible first roll.
			if _, err := tx.Exec("INSERT INTO dice_deals(id,player_id,faces,stake,expires_at) VALUES($1,$1,'{3,4,5}',2500,now()+interval '1 minute')", id); err != nil {
				t.Fatal(err)
			}
			if err := perform(tx, id, action{Kind: "dice-place", Quote: id, Die: 5}); err != nil {
				t.Fatal(err)
			}
			load := func() round {
				t.Helper()
				r, err := readRound(tx.QueryRow("SELECT "+roundFields+" FROM rounds WHERE player_id=$1", id))
				if err != nil {
					t.Fatal(err)
				}
				return r
			}
			r := load()
			if !r.Dice.Staged || len(r.Dice.Rolled) != 1 || r.Status != "active" || r.Cash != 2400 || r.Dice.Decision.Need != 7-r.Dice.Rolled[0] {
				t.Fatalf("wrong opening roll: %+v", r)
			}
			cmd := action{Round: r.ID, Version: r.Version, Kind: kind}
			if kind == "limited" || kind == "insufficient" {
				cmd.Kind = "double"
				if err := perform(tx, id, cmd); err == nil {
					t.Fatal("unfunded double accepted")
				}
				if after := load(); after.Version != r.Version || after.Stake != r.Stake || after.Cash != r.Cash {
					t.Fatal("failed double changed the offer")
				}
				cmd.Kind = "cash"
			}
			if err := perform(tx, id, cmd); err != nil {
				t.Fatal(err)
			}
			if err := perform(tx, id, cmd); err == nil {
				t.Fatal("settled twice")
			}
			end := load()
			stake, gross := int64(2500), r.Gross
			if cmd.Kind == "double" {
				stake, gross = 5000, r.Dice.Decision.DoubleGross
			}
			status, paid := "lost", int64(0)
			if cmd.Kind == "cash" {
				status, paid = "cashed", r.Cash
				if len(end.Dice.Rolled) != 1 {
					t.Fatal("cash-out rolled another die")
				}
			} else if len(end.Dice.Rolled) != 2 {
				t.Fatal("missing final die")
			} else if end.Dice.Total == 12 {
				status, paid = "won", gross
			}
			if end.Status != status || end.Paid != paid || end.Stake != stake || end.Gross != gross || end.Dice.Rolled[0] != r.Dice.Rolled[0] || end.Dice.Decision != nil {
				t.Fatalf("incorrect receipt: %+v", end)
			}
			var balance, reserve int64
			if err := tx.QueryRow("SELECT p.balance,r.balance FROM pockets p, pockets r WHERE p.id=$1 AND r.id=$2", id, r.ID).Scan(&balance, &reserve); err != nil {
				t.Fatal(err)
			}
			if balance != funds-stake+paid || reserve != 0 {
				t.Fatalf("incorrect wallet %d or reserve %d", balance, reserve)
			}
		})
	}
}
