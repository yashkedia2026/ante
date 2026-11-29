import test from "node:test";
import assert from "node:assert/strict";
import { blackjackFrames } from "../web/src/blackjackFrames.js";
function round(cards, dealer, hidden, result = "") {
  return {
    id: "r",
    status: hidden ? "active" : "won",
    blackjack: {
      hands: [{ cards, result }],
      dealer,
      hidden,
      turn: 0,
      moves: ["stand"],
    },
  };
}
test("opening natural deals four separate cards then turns over the hole card before the receipt", () => {
  const next = round([0, 9], [7, 8], false, "blackjack"),
    frames = blackjackFrames("deal", null, next);
  assert.deepEqual(
    frames.map((f) => [f.target, f.index]),
    [
      [0, 0],
      ["dealer", 0],
      [0, 1],
      ["dealer", 1],
      ["dealer", 1],
    ],
  );
  assert.deepEqual(
    frames.map((f) => f.round.blackjack.hidden),
    [false, false, false, true, false],
  );
  assert.deepEqual(
    frames.map((f) => f.round.blackjack.dealer.length),
    [0, 1, 1, 1, 2],
  );
  assert(
    frames.every(
      (f) =>
        f.round.status === "active" && f.round.blackjack.hands[0].result === "",
    ),
  );
  assert(frames.at(-1).hole);
});
test("stand turns the hole card before the dealer draws each additional card", () => {
  const before = round([8, 7], [2], true),
    after = round([8, 7], [2, 3, 1, 9], false, "lost");
  const frames = blackjackFrames("stand", before, after);
  assert.deepEqual(
    frames.map((f) => f.round.blackjack.dealer),
    [
      [2, 3],
      [2, 3, 1],
      [2, 3, 1, 9],
    ],
  );
  assert(frames[0].hole);
  assert(frames.slice(1).every((f) => !f.hole));
});
test("split deals one new card to each hand in turn", () => {
  const previous = round([7, 20], [9], true),
    next = round([7, 3], [9], true);
  next.blackjack.hands.push({ cards: [20, 2] });
  const frames = blackjackFrames("split", previous, next);
  assert.deepEqual(
    frames.map((f) => f.round.blackjack.hands.map((h) => h.cards)),
    [
      [[7, 3], [20]],
      [
        [7, 3],
        [20, 2],
      ],
    ],
  );
});
