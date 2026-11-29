package arcade

import (
	"crypto/rand"
	"errors"
	"math/big"
)

const blackjackGame = "blackjack"

// Only blackjackView crosses the API boundary. The remaining shoe and hole card stay private.
type blackjackState struct {
	Shoe   []byte
	Dealer []int
	Hands  []blackjackHand
	Turn   int
}
type blackjackHand struct {
	Cards  []int  `json:"cards"`
	Bet    int64  `json:"bet"`
	Result string `json:"result,omitempty"`
}
type cardCount struct {
	Total int  `json:"total"`
	Soft  bool `json:"soft"`
}

func visibleCounts(cards []int) []cardCount {
	counts := make([]cardCount, len(cards))
	for i := range cards {
		counts[i].Total, counts[i].Soft = countCards(cards[:i+1])
	}
	return counts
}

type shownHand struct {
	Counts []cardCount `json:"counts"`
	blackjackHand
	Total int  `json:"total"`
	Soft  bool `json:"soft"`
}
type blackjackView struct {
	DealerCounts []cardCount `json:"dealerCounts"`
	Dealer       []int       `json:"dealer"`
	DealerTotal  int         `json:"dealerTotal"`
	DealerSoft   bool        `json:"dealerSoft"`
	Hidden       bool        `json:"hidden"`
	Hands        []shownHand `json:"hands"`
	Turn         int         `json:"turn"`
	Moves        []string    `json:"moves"`
}

func newBlackjack(stake int64) (*blackjackState, error) {
	shoe := make([]byte, 52*6)
	for i := range shoe {
		shoe[i] = byte(i % 52)
	}
	for i := len(shoe) - 1; i > 0; i-- {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(i+1)))
		if err != nil {
			return nil, err
		}
		j := int(n.Int64())
		shoe[i], shoe[j] = shoe[j], shoe[i]
	}
	return dealBlackjack(shoe, stake), nil
}
func (b *blackjackState) draw() int {
	card := b.Shoe[0]
	b.Shoe = b.Shoe[1:]
	return int(card)
}
func cardValue(card int) int { return min(card%13+1, 10) }
func countCards(cards []int) (int, bool) {
	total, ace := 0, false
	for _, card := range cards {
		v := cardValue(card)
		total += v
		ace = ace || v == 1
	}
	soft := ace && total+10 <= 21
	if soft {
		total += 10
	}
	return total, soft
}
func dealBlackjack(shoe []byte, stake int64) *blackjackState {
	b := &blackjackState{Shoe: shoe, Hands: []blackjackHand{{Bet: stake}}}
	for i := 0; i < 2; i++ {
		b.Hands[0].Cards = append(b.Hands[0].Cards, b.draw())
		b.Dealer = append(b.Dealer, b.draw())
	}
	player, _ := countCards(b.Hands[0].Cards)
	dealer, _ := countCards(b.Dealer)
	switch {
	case player == 21 && dealer == 21:
		b.Hands[0].Result = "push"
	case player == 21:
		b.Hands[0].Result = "blackjack"
	case dealer == 21:
		b.Hands[0].Result = "lost"
	default:
		return b
	}
	b.Turn = len(b.Hands)
	return b
}
func (b *blackjackState) moves() []string {
	if b.Turn >= len(b.Hands) {
		return nil
	}
	moves := []string{"hit", "stand"}
	cards := b.Hands[b.Turn].Cards
	if len(cards) == 2 {
		moves = append(moves, "double")
		if len(b.Hands) == 1 && cardValue(cards[0]) == cardValue(cards[1]) {
			moves = append(moves, "split")
		}
	}
	return moves
}
func (b *blackjackState) view() *blackjackView {
	hidden := b.Turn < len(b.Hands)
	dealer := b.Dealer
	if hidden {
		dealer = dealer[:1]
	}
	total, soft := countCards(dealer)
	v := &blackjackView{DealerCounts: visibleCounts(dealer), Dealer: dealer, DealerTotal: total, DealerSoft: soft, Hidden: hidden, Turn: b.Turn, Moves: b.moves()}
	for _, h := range b.Hands {
		value, soft := countCards(h.Cards)
		v.Hands = append(v.Hands, shownHand{blackjackHand: h, Total: value, Soft: soft, Counts: visibleCounts(h.Cards)})
	}
	return v
}

// Advance past finished hands. Split aces receive exactly one additional card each.
func (b *blackjackState) advance(stand bool) {
	splitAces := len(b.Hands) == 2 && cardValue(b.Hands[0].Cards[0]) == 1 && cardValue(b.Hands[1].Cards[0]) == 1
	for b.Turn < len(b.Hands) {
		h := &b.Hands[b.Turn]
		total, _ := countCards(h.Cards)
		if !stand && !splitAces && total < 21 {
			return
		}
		if total > 21 {
			h.Result = "bust"
		}
		b.Turn++
		stand = false
	}
	b.resolveDealer()
}
func (b *blackjackState) resolveDealer() {
	needsDealer := false
	for _, hand := range b.Hands {
		needsDealer = needsDealer || hand.Result != "bust"
	}
	dealer, _ := countCards(b.Dealer)
	for needsDealer && dealer < 17 {
		b.Dealer = append(b.Dealer, b.draw())
		dealer, _ = countCards(b.Dealer)
	}
	for i := range b.Hands {
		h := &b.Hands[i]
		if h.Result == "bust" {
			continue
		}
		total, _ := countCards(h.Cards)
		switch {
		case dealer > 21 || total > dealer:
			h.Result = "won"
		case total == dealer:
			h.Result = "push"
		default:
			h.Result = "lost"
		}
	}
}
func (b *blackjackState) move(kind string) error {
	h := &b.Hands[b.Turn]
	switch kind {
	case "hit", "double":
		if kind == "double" {
			h.Bet *= 2
		}
		h.Cards = append(h.Cards, b.draw())
		b.advance(kind == "double")
	case "stand":
		b.advance(true)
	case "split":
		other := h.Cards[1]
		h.Cards = []int{h.Cards[0], b.draw()}
		right := blackjackHand{Bet: h.Bet, Cards: []int{other, b.draw()}}
		b.Hands = append(b.Hands, right)
		b.advance(false)
	default:
		return errors.New("invalid blackjack move")
	}
	return nil
}
func (b *blackjackState) settle(r *round) {
	if b.Turn < len(b.Hands) {
		return
	}
	for _, h := range b.Hands {
		switch h.Result {
		case "blackjack":
			r.Paid += h.Bet * 5 / 2
		case "won":
			r.Paid += h.Bet * 2
		case "push":
			r.Paid += h.Bet
		}
	}
	switch {
	case r.Paid > r.Stake:
		r.Status = "won"
	case r.Paid == r.Stake:
		r.Status = "push"
	default:
		r.Status = "lost"
	}
}
