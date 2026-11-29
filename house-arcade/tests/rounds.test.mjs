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
