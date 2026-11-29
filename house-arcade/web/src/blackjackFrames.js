// Each frame contains only cards that have reached the felt. Final totals and outcomes
// come from the server when the last frame finishes.
export function blackjackFrames(kind, previous, next) {
  const final = next.blackjack,
    prior = previous?.blackjack;
  const opening = kind === "deal",
    splitting = kind === "split";
  const hands = final.hands.map((h, i) => ({
    ...h,
    result: "",
    total: null,
    soft: false,
    cards: opening ? [] : splitting ? [h.cards[0]] : [...prior.hands[i].cards],
  }));
  const dealer = opening ? [] : [...prior.dealer];
  let hidden = opening ? false : prior.hidden;
  const frames = [];
  function record(target, index, caption, hole = false) {
    const visible = {
      ...final,
      hands: hands.map((h) => ({
        ...h,
        ...h.counts?.[h.cards.length - 1],
        cards: [...h.cards],
      })),
      dealer: [...dealer],
      hidden,
      dealerTotal: final.dealerCounts?.[dealer.length - 1]?.total ?? null,
      dealerSoft: final.dealerCounts?.[dealer.length - 1]?.soft ?? false,
      moves: [],
      turn: -1,
    };
    frames.push({
      round: { ...next, status: "active", blackjack: visible },
      target,
      index,
      caption,
      hole,
      duration: hole ? 620 : 540,
    });
  }
  function player(i) {
    const index = hands[i].cards.length;
    hands[i].cards.push(final.hands[i].cards[index]);
    record(
      i,
      index,
      opening
        ? "Dealing your hand"
        : splitting
          ? `Dealing hand ${i + 1}`
          : "Drawing your card",
    );
  }
  if (opening) {
    player(0);
    dealer.push(final.dealer[0]);
    record("dealer", 0, "Dealer’s upcard");
    player(0);
    hidden = true;
    record("dealer", 1, "Dealer’s hole card");
  } else {
    for (let i = 0; i < hands.length; i++)
      while (hands[i].cards.length < final.hands[i].cards.length) player(i);
  }
  if (hidden && !final.hidden) {
    hidden = false;
    dealer.push(final.dealer[1]);
    record("dealer", 1, "Dealer reveals", true);
  }
  while (dealer.length < final.dealer.length) {
    const index = dealer.length;
    dealer.push(final.dealer[index]);
    record("dealer", index, "Dealer draws");
  }
  return frames;
}
