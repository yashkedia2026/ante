import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = process.env.ANTE_ORIGIN || "http://127.0.0.1:4317";
if (new URL(base).hostname !== "127.0.0.1")
  throw Error("Run these tests against a local demo");
async function guest() {
  const session = await fetch(base + "/api/session", {
    method: "POST",
    headers: { Origin: base },
  });
  assert.equal(session.status, 201);
  const cookie = session.headers.get("set-cookie").split(";")[0];
  return async (path, body, key = randomUUID()) => {
    const response = await fetch(base + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Cookie: cookie,
        Origin: base,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return [response.status, await response.json()];
  };
}
test("placing, resuming and settling a round each leave one balanced receipt", async () => {
  const api = await guest();
  const [qs, q] = await api("quote", { pattern: "HTH", stake: 100 });
  assert.equal(qs, 200);
  assert.equal(q.gross, 28800);
  const bet = { kind: "place", quote: q.id },
    key = randomUUID();
  const opened = await Promise.all([
    api("action", bet, key),
    api("action", bet, key),
  ]);
  for (const [status, s] of opened) {
    assert.equal(status, 200);
    assert.equal(s.balance, 90000);
    assert.equal(s.entries.filter((e) => e.reason === "stake").length, 1);
  }
  let [, s] = await api("state");
  const id = s.active.id;
  const rival = await guest();
  assert.equal(
    (await rival("action", { kind: "flip", round: id, version: 0 }))[0],
    409,
  );
  const flip = { kind: "flip", round: id, version: 0 };
  const actions = await Promise.all([api("action", flip), api("action", flip)]);
  assert.deepEqual(actions.map((a) => a[0]).sort(), [200, 409]);
  [, s] = await api("state");
  assert.equal(s.active.version, 1);
  const racing = await Promise.all([
    api("action", { kind: "flip", round: id, version: 1 }),
    api("action", { kind: "cash", round: id, version: 1 }),
  ]);
  assert.deepEqual(racing.map((a) => a[0]).sort(), [200, 409]);
  [, s] = await api("state");
  for (let i = 0; s.active && i < 256; i++) {
    const r = s.active;
    const [ok, next] = await api("action", {
      kind: r.cash > 0 ? "cash" : "flip",
      version: r.version,
      round: id,
    });
    assert.equal(ok, 200);
    s = next;
  }
  assert.equal(s.active, null);
  assert.equal(s.history.length, 1);
  assert.equal(s.balance, 90000 + s.history[0].paid);
  assert.equal(
    s.entries.reduce((a, e) => a + e.amount, 0),
    s.balance,
  );
});
test("refills, loss limits and quotes are enforced per wallet", async () => {
  const a = await guest(),
    b = await guest();
  const [, q] = await a("quote", { pattern: "HHH", stake: 20 });
  assert.equal((await b("action", { kind: "place", quote: q.id }))[0], 409);
  assert.equal((await a("action", { kind: "limit", limit: 5 }))[0], 200);
  assert.equal((await a("action", { kind: "place", quote: q.id }))[0], 409);
  assert.equal((await a("action", { kind: "refill" }))[1].balance, 200000);
  assert.equal((await a("action", { kind: "refill" }))[0], 409);
});

test("dice quotes, ownership, one-time rolls and wallet settlement", async () => {
  const a = await guest(),
    b = await guest();
  const [ok, offer] = await a("dice-deal", { stake: 25 });
  assert.equal(ok, 200);
  const faces = offer.options.map((x) => x.face);
  assert.equal(new Set(faces).size, 3);
  const [, again] = await a("dice-deal", { stake: 25 });
  assert.deepEqual(again, offer);
  const [, newOffer] = await a("dice-deal", { stake: 100 });
  assert.deepEqual(
    newOffer.options.map((o) => o.face),
    faces,
  );
  const selected = newOffer.options[0];
  const place = { kind: "place", quote: newOffer.id, die: selected.face };
  assert.equal((await a("action", { ...place, quote: offer.id }))[0], 409);
  assert.equal(
    (
      await a("action", {
        ...place,
        die: [1, 2, 3, 4, 5, 6].find((n) => !faces.includes(n)),
      })
    )[0],
    409,
  );
  assert.equal((await b("action", place))[0], 409);
  const [, s] = await a("action", place);
  assert.equal(s.active.game, "lock-roll");
  assert.equal(s.balance, 90000);
  const r = s.active;
  assert.equal(r.dice.face, selected.face);
  assert.equal(r.gross, selected.gross);
  assert.deepEqual((await a("state"))[1].active, r);
  for (const kind of ["flip", "cash"])
    assert.equal(
      (await a("action", { kind, round: r.id, version: 0 }))[0],
      409,
    );
  const req = { kind: "roll", round: r.id, version: 0 },
    key = randomUUID();
  const done = await Promise.all([
    a("action", req, key),
    a("action", req, key),
  ]);
  for (const [status, s] of done) {
    assert.equal(status, 200);
    assert.equal(s.active, null);
    assert.equal(s.history.length, 1);
    const result = s.history[0];
    const dice = result.dice;
    assert.equal(dice.rolled.length, 2);
    assert(dice.rolled.every((n) => n >= 1 && n <= 6));
    assert.equal(dice.total, dice.face + dice.rolled[0] + dice.rolled[1]);
    assert.equal(result.paid, dice.total === 12 ? selected.gross : 0);
    assert.equal(s.balance, 90000 + result.paid);
  }
  assert.equal((await a("action", req))[0], 409);
});

test("locking a die reveals it once and competing final choices settle one receipt", async () => {
  const api = await guest();
  const [, offer] = await api("dice-deal", { stake: 25 });
  const selected = offer.options.reduce((best, o) =>
    o.gross < best.gross ? o : best,
  );
  const bet = { kind: "dice-place", quote: offer.id, die: selected.face };
  const key = randomUUID();
  const [opening, replay] = await Promise.all([
    api("action", bet, key),
    api("action", bet, key),
  ]);
  assert.equal(opening[0], 200);
  assert.deepEqual(replay, opening);
  const s = opening[1];
  assert.equal(s.balance, 97500);
  const r = s.active || s.history[0];
  assert.equal(r.dice.staged, true);
  assert.equal(r.dice.rolled.length, 1);
  assert.equal(r.dice.total, selected.face + r.dice.rolled[0]);
  const final = { round: r.id, version: r.version };
  assert.deepEqual((await api("state"))[1].active, s.active);
  if (!s.active) {
    assert.equal(r.status, "lost");
    assert(12 - r.dice.total < 1 || 12 - r.dice.total > 6);
    assert.equal((await api("action", { ...final, kind: "double" }))[0], 409);
    return;
  }
  assert.equal(r.dice.decision.need, 12 - r.dice.total);
  const decisions = await Promise.all(
    ["cash", "double"].map((kind) => api("action", { ...final, kind })),
  );
  assert.deepEqual(decisions.map(([status]) => status).sort(), [200, 409]);
  const settled = decisions.find(([status]) => status === 200)[1];
  assert.equal(settled.history.length, 1);
  const receipt = settled.history[0];
  assert.equal(receipt.dice.rolled[0], r.dice.rolled[0]);
  assert.equal(receipt.stake, receipt.status === "cashed" ? 2500 : 5000);
  assert.equal(settled.balance, 100000 - receipt.stake + receipt.paid);
});

test("blackjack keeps the hole card private and settles each wager once", async () => {
  const a = await guest(),
    b = await guest();
  assert.equal((await a("action", { kind: "deal", stake: 501 }))[0], 409);
  assert.equal((await a("action", { kind: "limit", limit: 20 }))[0], 200);
  assert.equal((await a("action", { kind: "deal", stake: 21 }))[0], 409);
  const bet = { kind: "deal", stake: 15 },
    key = randomUUID();
  const before = (await a("state"))[1];
  const [first, replay] = await Promise.all([
    a("action", bet, key),
    a("action", bet, key),
  ]);
  assert.equal(first[0], 200);
  assert.deepEqual(replay, first);
  let s = first[1];
  if (s.active) {
    const r = s.active;
    assert.equal(r.blackjack.dealer.length, 1);
    assert.equal(r.blackjack.hidden, true);
    assert.equal(r.blackjack.hands[0].cards.length, 2);
    assert(!JSON.stringify(s).toLowerCase().includes('"shoe"'));
    assert.deepEqual((await a("state"))[1].active, r);
    const cmd = { kind: "stand", round: r.id, version: r.version };
    assert.equal((await b("action", cmd))[0], 409);
    for (const kind of ["flip", "roll", "cash", "double"])
      assert.equal((await a("action", { ...cmd, kind }))[0], 409);
    assert.equal((await a("action", bet))[0], 409);
    const concurrent = await Promise.all([a("action", cmd), a("action", cmd)]);
    assert.deepEqual(concurrent.map(([code]) => code).sort(), [200, 409]);
    s = concurrent.find(([code]) => code === 200)[1];
  }
  assert.equal(s.active, null);
  assert.equal(s.history.length, 1);
  const receipt = s.history[0];
  assert.equal(receipt.game, "blackjack");
  assert.equal(receipt.blackjack.hidden, false);
  assert(receipt.blackjack.dealer.length >= 2);
  assert.equal(s.balance, before.balance - receipt.stake + receipt.paid);
  assert.equal(
    s.entries.reduce((sum, e) => sum + e.amount, 0),
    s.balance,
  );
});

test("Andar Bahar binds the shown card, stake and side to one wallet and reveals once per version", async () => {
  const a = await guest(),
    other = await guest();
  assert.equal((await a("andar-offer", { stake: 0 }))[0], 400);
  const [ok, old] = await a("andar-offer", { stake: 10 });
  assert.equal(ok, 200);
  const [, offer] = await a("andar-offer", { stake: 25 });
  assert.equal(offer.middle, old.middle);
  assert.deepEqual((await a("andar-offer", { stake: 25 }))[1], offer);
  assert.deepEqual(
    offer.options.map((p) => p.gross),
    [4750, 5000],
  );
  const bet = { kind: "andar-place", side: "Andar", quote: offer.id };
  assert.equal((await other("action", bet))[0], 409);
  assert.equal((await a("action", { ...bet, quote: old.id }))[0], 409);
  assert.equal((await a("action", { ...bet, side: "both" }))[0], 409);
  const key = randomUUID();
  const [open, replay] = await Promise.all([
    a("action", bet, key),
    a("action", bet, key),
  ]);
  assert.equal(open[0], 200);
  assert.deepEqual(replay, open);
  let state = open[1];
  const r = state.active;
  assert.equal(r.andarBahar.middle, offer.middle);
  assert.deepEqual(r.andarBahar.drawn, []);
  assert.equal(r.gross, offer.options[0].gross);
  assert.equal(state.balance, 97500);
  const step = { kind: "andar-next", round: r.id, version: 0 };
  assert.equal((await other("action", step))[0], 409);
  assert.equal((await a("action", { ...step, kind: "hit" }))[0], 409);
  assert.equal((await a("action", { kind: "deal", stake: 1 }))[0], 409);
  const race = await Promise.all([a("action", step), a("action", step)]);
  assert.deepEqual(race.map(([s]) => s).sort(), [200, 409]);
  state = race.find(([s]) => s === 200)[1];
  while (state.active) {
    const active = state.active,
      cards = active.andarBahar.drawn;
    assert.equal(active.version, cards.length);
    assert(cards.length < 49);
    assert(cards.every((c) => c % 13 !== offer.middle % 13));
    assert.equal(active.andarBahar.winner, undefined);
    if (cards.length === 1)
      assert.deepEqual((await a("state"))[1].active, active);
    const [ok, next] = await a("action", { ...step, version: active.version });
    assert.equal(ok, 200);
    state = next;
  }
  assert.equal(state.history.length, 1);
  const receipt = state.history[0],
    h = receipt.andarBahar;
  assert.equal(new Set([h.middle, ...h.drawn]).size, 1 + h.drawn.length);
  assert.equal(h.drawn.at(-1) % 13, h.middle % 13);
  assert.equal(h.winner, h.drawn.length % 2 ? "Andar" : "Bahar");
  assert.equal(receipt.paid, h.winner === h.side ? 4750 : 0);
  assert.equal(state.balance, 97500 + receipt.paid);
  assert.equal(
    (await a("action", { ...step, version: receipt.version }))[0],
    409,
  );
});
