package arcade

import (
	"crypto/rand"
	"encoding/hex"
	"math/big"
	"strings"
)

type Rule struct {
	House      string `json:"house"`
	OneIn      int64  `json:"oneIn"`
	Multiplier string `json:"multiplier"`
}

var rules = map[string]Rule{
	"HHH": {"THH", 8, "7.68"}, "HHT": {"THH", 4, "3.84"},
	"HTH": {"HHT", 3, "2.88"}, "HTT": {"HHT", 3, "2.88"},
	"THH": {"TTH", 3, "2.88"}, "THT": {"TTH", 3, "2.88"},
	"TTH": {"HTT", 4, "3.84"}, "TTT": {"HTT", 8, "7.68"},
}

// A live state is the longest revealed suffix that could still start a pattern.
func suffixState(sequence string, prefixes []string) string {
	best := ""
	for _, prefix := range prefixes {
		if len(prefix) > len(best) && strings.HasSuffix(sequence, prefix) {
			best = prefix
		}
	}
	return best
}

type oddsModel struct {
	states      []string
	probability map[string]*big.Rat
}

var odds = buildOdds()

func buildOdds() map[string]oddsModel {
	models := make(map[string]oddsModel)
	for player, rule := range rules {
		states := []string{""}
		index := map[string]int{"": 0}
		for _, pattern := range []string{player, rule.House} {
			for k := 1; k < 3; k++ {
				prefix := pattern[:k]
				if _, ok := index[prefix]; !ok {
					index[prefix] = len(states)
					states = append(states, prefix)
				}
			}
		}
		// Solve 2*p(state) = p(after H) + p(after T), with terminal values 1 and 0.
		n := len(states)
		m := make([][]*big.Rat, n)
		for i, s := range states {
			m[i] = make([]*big.Rat, n+1)
			for j := range m[i] {
				m[i][j] = new(big.Rat)
			}
			m[i][i].SetInt64(2)
			for _, flip := range []string{"H", "T"} {
				next := s + flip
				switch next {
				case player:
					m[i][n].Add(m[i][n], big.NewRat(1, 1))
				case rule.House:
				default:
					j := index[suffixState(next, states)]
					m[i][j].Sub(m[i][j], big.NewRat(1, 1))
				}
			}
		}
		for j := 0; j < n; j++ {
			pivot := j
			for m[pivot][j].Sign() == 0 {
				pivot++
			}
			m[j], m[pivot] = m[pivot], m[j]
			div := new(big.Rat).Set(m[j][j])
			for k := j; k <= n; k++ {
				m[j][k].Quo(m[j][k], div)
			}
			for i := 0; i < n; i++ {
				if i == j {
					continue
				}
				factor := new(big.Rat).Set(m[i][j])
				for k := j; k <= n; k++ {
					m[i][k].Sub(m[i][k], new(big.Rat).Mul(factor, m[j][k]))
				}
			}
		}
		model := oddsModel{states, map[string]*big.Rat{}}
		for i, s := range states {
			model.probability[s] = m[i][n]
		}
		models[player] = model
	}
	return models
}

func cashValue(player, flips string, gross int64) int64 {
	model := odds[player]
	p := model.probability[suffixState(flips, model.states)]
	return gross * p.Num().Int64() / p.Denom().Int64()
}

func randomID(size int) (string, error) {
	b := make([]byte, size)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return hex.EncodeToString(b), nil
}

func flipCoin() (string, error) {
	var b [1]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	if b[0]&1 == 0 {
		return "H", nil
	}
	return "T", nil
}
