import React, { useState } from "react";
import { ArrowLeft, Info, Spade, Volume2, VolumeX } from "lucide-react";
import { points } from "./api";
import { playCardSlide } from "./tableSound";
import "./blackjack.css";

const ranks = [
  "A",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
  "10",
  "J",
  "Q",
  "K",
];
const suits = ["♠", "♥", "♣", "♦"];
const suitNames = ["spades", "hearts", "clubs", "diamonds"];
const moves = { hit: "Hit", stand: "Stand", double: "Double", split: "Split" };
const results = {
  blackjack: "Blackjack",
  won: "Won",
  lost: "Lost",
  bust: "Bust",
  push: "Push",
};

function Card({ card, back = false }) {
  if (back)
    return (
      <span
        className="playing-card card-back"
        role="img"
        aria-label="Face-down card"
      >
        <i>♠</i>
      </span>
    );
  const suit = Math.floor(card / 13);
  const rank = ranks[card % 13];
  return (
    <span
      className={"playing-card card-front" + (suit % 2 ? " red-suit" : "")}
      role="img"
      aria-label={rank + " of " + suitNames[suit]}
    >
      <span className="card-corner">
        {rank}
        <small>{suits[suit]}</small>
      </span>
      <b className="card-suit">{suits[suit]}</b>
      <span className="card-corner reverse">
        {rank}
        <small>{suits[suit]}</small>
      </span>
    </span>
  );
}

export function BlackjackArt() {
  return (
    <div className="blackjack-art" aria-hidden="true">
      <div className="cover-cards">
        <Card card={25} />
        <Card card={0} />
      </div>
    </div>
  );
}
function Hand({ name, cards, hidden, total, soft, active, result }) {
  return (
    <section
      className={"bj-hand" + (active ? " acting" : "")}
      aria-label={name}
    >
      <div className="bj-hand-label">
        {name}{" "}
        {total != null && (
          <strong>
            {soft ? "Soft " : ""}
            {total}
          </strong>
        )}{" "}
        {result && <span>{results[result]}</span>}
      </div>
      <div className="bj-cards">
        {cards?.map((card, i) => (
          <Card card={card} key={i + "-" + card} />
        ))}
        {hidden && <Card back />}
        {!cards && (
          <span className="card-outline" aria-hidden="true">
            ♤
          </span>
        )}
      </div>
    </section>
  );
}

export function BlackjackTable({
  state,
  act,
  busy,
  go,
  open,
  sound,
  toggleSound,
}) {
  const [stake, setStake] = useState("25");
  const [dismissed, setDismissed] = useState(null);
  const latest = state.history[0];
  const round =
    state.active ||
    (latest?.game === "blackjack" && latest.id !== dismissed ? latest : null);
  const hand = round?.blackjack;
  const live = round?.status === "active";
  const valid = /^[1-9]\d{0,2}$/.test(stake) && +stake <= 500;
  const receipt = round && !live;
  async function play(kind) {
    if (busy) return;
    const data = await act(
      kind === "deal"
        ? { kind, stake: Number(stake) }
        : { kind, round: round.id, version: round.version },
    );
    if (data && sound) playCardSlide();
  }
  const remaining = Math.min(
    state.balance,
    state.limit - state.loss - (round?.stake || 0),
  );
  const current = live ? hand.hands[hand.turn] : null;
  const caption = live
    ? hand.hands.length === 2
      ? `Play hand ${hand.turn + 1} of 2`
      : "Your move"
    : receipt
      ? hand.hands.length === 1 && hand.hands[0].result === "blackjack"
        ? "Blackjack!"
        : { won: "You win", lost: "Dealer wins", push: "Push" }[round.status]
      : "Blackjack pays 3 to 2";
  return (
    <section className="table-page">
      <button className="back" onClick={() => go("lobby")}>
        <ArrowLeft size={16} /> Casino lobby
      </button>
      <div className="section-heading">
        <div>
          <div className="eyebrow">
            <Spade size={15} /> ANTE ORIGINALS
          </div>
          <h1>Blackjack</h1>
        </div>
        <div className="tools">
          <button
            aria-label={sound ? "Mute sound" : "Enable sound"}
            onClick={toggleSound}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            aria-label="Blackjack rules"
            onClick={() => open("blackjack-guide")}
          >
            <Info />
          </button>
        </div>
      </div>
      <div className="game-layout">
        <div className="bj-felt" key={round?.id || "waiting"}>
          <div className="dealer-rail">
            <Hand
              name="Dealer"
              cards={hand?.dealer}
              hidden={hand?.hidden}
              total={hand?.dealerTotal}
              soft={hand?.dealerSoft}
            />
            <button
              className="card-shoe"
              aria-label="Draw a card (Hit)"
              disabled={!live || busy}
              onClick={() => play("hit")}
            >
              <Card back />
            </button>
          </div>
          <div className="felt-inscription" role="status">
            <span />
            {caption}
            <span />
          </div>
          <div className="player-rail">
            {hand ? (
              hand.hands.map((h, i) => (
                <Hand
                  key={i}
                  name={hand.hands.length === 1 ? "Your hand" : `Hand ${i + 1}`}
                  cards={h.cards}
                  total={h.total}
                  soft={h.soft}
                  active={live && i === hand.turn}
                  result={h.result}
                />
              ))
            ) : (
              <Hand name="Your hand" />
            )}
          </div>
        </div>
        <aside className="slip">
          <h2>{!round ? "Bet slip" : live ? "Your hand" : "Hand receipt"}</h2>
          {!round && (
            <>
              <label htmlFor="bj-stake">
                Bet amount <small>PTS</small>
              </label>
              <input
                id="bj-stake"
                type="number"
                min="1"
                max="500"
                step="1"
                value={stake}
                onChange={(e) => setStake(e.target.value)}
              />
              <div className="presets">
                {[10, 25, 50, 100].map((n) => (
                  <button
                    key={n}
                    className={+stake === n ? "chosen" : ""}
                    onClick={() => setStake(String(n))}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </>
          )}
          <dl>
            {round && (
              <div>
                <dt>Total bet</dt>
                <dd>{points(round.stake)} pts</dd>
              </div>
            )}
            {receipt ? (
              <>
                <div>
                  <dt>Returned</dt>
                  <dd>{points(round.paid)} pts</dd>
                </div>
                <div>
                  <dt>Net result</dt>
                  <dd>
                    {round.net > 0 ? "+" : ""}
                    {points(round.net)} pts
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div>
                  <dt>Blackjack pays</dt>
                  <dd>3:2</dd>
                </div>
                <div>
                  <dt>Regular win pays</dt>
                  <dd>1:1</dd>
                </div>
                <div>
                  <dt>Dealer stands on</dt>
                  <dd>All 17s</dd>
                </div>
              </>
            )}
          </dl>
          {!round ? (
            <button
              className="gold wide"
              disabled={busy || !valid || +stake * 100 > remaining}
              onClick={() => play("deal")}
            >
              Deal cards
            </button>
          ) : live ? (
            <div className="bj-moves">
              {hand.moves.map((kind) => {
                const extra = kind === "double" || kind === "split";
                return (
                  <button
                    key={kind}
                    className={kind === "hit" ? "gold" : "secondary"}
                    disabled={busy || (extra && current.bet > remaining)}
                    onClick={() => play(kind)}
                  >
                    {moves[kind]}
                    {extra && <small>+{points(current.bet)} pts</small>}
                  </button>
                );
              })}
            </div>
          ) : (
            <button
              className="gold wide"
              onClick={() => setDismissed(round.id)}
            >
              New bet
            </button>
          )}
          {!round && valid && +stake * 100 > remaining && (
            <p className="error">
              Choose a bet within your balance and daily limit.
            </p>
          )}
        </aside>
      </div>
    </section>
  );
}

export function BlackjackGuide() {
  return (
    <>
      <div className="modal-icon">
        <Spade />
      </div>
      <h2>Blackjack rules</h2>
      <p>
        Beat the dealer without going over 21. Each hand starts with a freshly
        shuffled six-deck shoe. Face cards count as 10. An ace counts as 1 or
        11.
      </p>
      <ol>
        <li>
          Bet 1–500 points. An opening ace and a ten-value card pays 3:2 profit.
          Two naturals tie.
        </li>
        <li>
          Hit to take a card or stand to keep your total. Double on your first
          two cards to match your bet and take exactly one card.
        </li>
        <li>
          Split two equal-value cards once by matching your bet. Play each hand
          separately. Split aces get one more card each. A split-hand 21 pays
          even money.
        </li>
        <li>
          The dealer checks for blackjack before your turn and stands on all
          17s. An ordinary win pays even money. A tie returns the bet.
        </li>
      </ol>
    </>
  );
}
