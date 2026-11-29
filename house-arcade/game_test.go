package arcade

import (
	"math/big"
	"strings"
	"testing"
)

func TestOddsForEveryPatternAndReachableState(t *testing.T) {
	for pattern, rule := range rules {
		model := odds[pattern]
		if model.probability[""].Cmp(big.NewRat(1, rule.OneIn)) != 0 {
			t.Fatalf("wrong opening odds for %s", pattern)
		}
		for _, state := range model.states {
			nextTotal := new(big.Rat)
			for _, flip := range []string{"H", "T"} {
				s := state + flip
				switch {
				case strings.HasSuffix(s, pattern):
					nextTotal.Add(nextTotal, big.NewRat(1, 1))
				case strings.HasSuffix(s, rule.House):
				default:
					nextTotal.Add(nextTotal, model.probability[suffixState(s, model.states)])
				}
			}
			want := nextTotal.Quo(nextTotal, big.NewRat(2, 1))
			if want.Cmp(model.probability[state]) != 0 {
				t.Fatalf("%s after %s: %s", pattern, state, want)
			}
		}
		if got := cashValue(pattern, "", 9600*rule.OneIn); got != 9600 {
			t.Fatalf("opening cash value for %s = %d", pattern, got)
		}
	}
}
func TestOverlappingCashOffers(t *testing.T) {
	for flips, want := range map[string]int64{"T": 9600, "THT": 19200, "THH": 0} {
		if got := cashValue("HTH", flips, 28800); got != want {
			t.Fatalf("%s: got %d, want %d", flips, got, want)
		}
	}
}
