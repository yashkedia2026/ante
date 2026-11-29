package arcade

import "testing"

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
