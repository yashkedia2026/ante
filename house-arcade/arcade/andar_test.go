package arcade

import "testing"

func TestAndarFirstRankMatchAndDeck(t *testing.T) {
	h := andarHand{Middle: 10} // jack of spades
	if len(h.remaining()) != 51 {
		t.Fatal("middle card still in deck")
	}
	h.reveal(9) // a ten, not a jack
	if h.Winner != "" {
		t.Fatal("matched blackjack value instead of rank")
	}
	h.reveal(23) // jack of hearts
	if h.Winner != "Bahar" {
		t.Fatalf("second card should belong to Bahar: %v", h)
	}
	var seen [52]bool
	for _, c := range h.remaining() {
		if c == 10 || c == 9 || c == 23 || seen[c] {
			t.Fatal("used card returned to deck")
		}
		seen[c] = true
	}
	h = andarHand{Middle: 0}
	for c := 0; c < 52; c++ {
		if c%13 != 0 {
			h.reveal(c)
		}
	}
	if h.Winner != "" || len(h.remaining()) != 3 {
		t.Fatal("bad maximum-length deal")
	}
	h.reveal(39)
	if len(h.Drawn) != 49 || h.Winner != "Andar" {
		t.Fatal("last possible match should land on Andar")
	}
}
func TestAndarPrices(t *testing.T) {
	// Enumerate every possible placement of the three matching ranks after the middle.
	var andar, bahar int
	for i := 1; i <= 49; i++ {
		for j := i + 1; j <= 50; j++ {
			for k := j + 1; k <= 51; k++ {
				if i%2 == 1 {
					andar++
				} else {
					bahar++
				}
			}
		}
	}
	if andar != 10725 || bahar != 10100 {
		t.Fatal("unexpected side probabilities")
	}
	for _, tc := range []struct {
		side   string
		ways   int
		chance string
		gross  int64
	}{{"Andar", andar, "51.50%", 190}, {"Bahar", bahar, "48.50%", 200}} {
		p, err := andarTerms(tc.side, 100)
		if err != nil || p.Gross != tc.gross || p.Chance != tc.chance || int64(tc.ways)*p.Gross >= int64(andar+bahar)*100 {
			t.Fatalf("bad terms: %+v", p)
		}
	}
	if _, err := andarTerms("other", 100); err == nil {
		t.Fatal("invalid side accepted")
	}
}
