import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Layers,
  Info,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, points } from "./api";
import { Card } from "./Card";
import { useCardSequence } from "./useCardSequence";
import "./andar.css";

const sides = ["Andar", "Bahar"];

export function AndarArt() {
  return (
    <div className="ab-art" aria-hidden="true">
      <div className="ab-cover">
        <Card back />
        <Card card={32} />
        <Card card={6} />
      </div>
    </div>
  );
}
function Lane({ side, cards, selected, winner, arriving }) {
  return (
    <div
      className={"ab-lane" + (winner ? " matched" : "")}
      aria-label={side + " pile"}
    >
      <div className="ab-lane-heading">
        <strong>{side}</strong>
        <small>{cards.length}</small>
      </div>
      <div className="ab-stack">
        {cards.length ? (
          cards
            .slice(-3)
            .map((card) => (
              <Card
                key={card}
                card={card}
                motion={arriving === card ? "card-incoming" : ""}
              />
            ))
        ) : (
          <span className="ab-space" aria-hidden="true" />
        )}
      </div>
      <small>
        {winner ? "Rank matched" : selected ? "Your side" : "\u00a0"}
      </small>
    </div>
  );
}
function Deck({ disabled, onDraw }) {
  const start = useRef(null),
    skipClick = useRef(false);
  return (
    <button
      className="ab-deck"
      data-card-origin
      disabled={disabled}
      aria-label="Deal one card from the deck"
      onPointerDown={(e) => {
        skipClick.current = false;
        start.current = e.isPrimary
          ? { x: e.clientX, y: e.clientY, id: e.pointerId }
          : null;
        if (start.current) e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerCancel={() => {
        start.current = null;
        skipClick.current = true;
      }}
      onPointerUp={(e) => {
        const p = start.current;
        start.current = null;
        if (!p || p.id !== e.pointerId) return;
        const dy = p.y - e.clientY,
          dx = Math.abs(e.clientX - p.x);
        if (Math.max(Math.abs(dy), dx) > 12) {
          skipClick.current = true;
          if (dy >= 44 && dy > 1.4 * dx) onDraw();
        }
      }}
      onClick={(e) => {
        if (e.detail === 0 || !skipClick.current) onDraw();
        skipClick.current = false;
      }}
    >
      <Card back />
    </button>
  );
}
export function AndarBaharTable({
  state,
  act,
  busy,
  go,
  open,
  sound,
  toggleSound,
}) {
  const [stake, setStake] = useState("25"),
    [side, setSide] = useState(null);
  const [offer, setOffer] = useState(null),
    [error, setError] = useState(""),
    [revision, setRevision] = useState(0);
  const [dismissed, setDismissed] = useState(null),
    [automatic, setAutomatic] = useState(true);
  const { frame, present, tableRef, showTable } = useCardSequence(sound);
  const latest = state.history[0],
    live = state.active;
  const round =
    frame?.round ||
    live ||
    (latest?.game === "andar-bahar" && latest.id !== dismissed ? latest : null);
  const hand = round?.andarBahar,
    valid = /^[1-9]\d{0,2}$/.test(stake) && +stake <= 500;
  const current = offer?.stake === Number(stake) * 100 ? offer : null;
  const selected = hand?.side || side,
    price = current?.options.find((o) => o.side === selected);
  const middle = hand?.middle ?? current?.middle;
  const drawn = hand?.drawn || [],
    next = sides[drawn.length % 2];
  const maximum = Math.min(state.balance, state.limit - state.loss);
  useEffect(() => {
    if (round || !valid) return;
    let keep = true;
    setError("");
    setOffer(null);
    const timer = setTimeout(async () => {
      try {
        const value = await api("andar-offer", { stake: Number(stake) });
        if (keep) setOffer(value);
      } catch (e) {
        if (keep) setError(e.message);
      }
    }, 100);
    return () => {
      keep = false;
      clearTimeout(timer);
    };
  }, [round?.id, valid, stake, revision]);
  async function place() {
    if (busy || !price) return;
    setAutomatic(true);
    const data = await act({ kind: "andar-place", side, quote: current.id });
    if (data) showTable();
    else setRevision((n) => n + 1);
  }
  async function draw() {
    if (!live || busy || frame) return;
    const data = await act(
      { kind: "andar-next", round: live.id, version: live.version },
      (state) => {
        const confirmed = state.active || state.history[0];
        const shown = {
          ...confirmed,
          status: "active",
          andarBahar: { ...confirmed.andarBahar, winner: "" },
        };
        return present([
          { round: shown, card: shown.andarBahar.drawn.at(-1), duration: 560 },
        ]);
      },
    );
    if (!data) setAutomatic(false);
  }
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) setAutomatic(false);
    };
    document.addEventListener("visibilitychange", hidden);
    return () => document.removeEventListener("visibilitychange", hidden);
  }, []);
  useEffect(() => {
    if (!live || busy || !automatic || document.hidden) return;
    const timer = setTimeout(
      () => drawRef.current(),
      live.version === 0 ? 750 : 300,
    );
    return () => clearTimeout(timer);
  }, [live?.id, live?.version, busy, automatic]);
  const settled = round?.status === "won" || round?.status === "lost";
  return (
    <section className="table-page">
      <button className="back" onClick={() => go("lobby")}>
        <ArrowLeft size={16} /> Casino lobby
      </button>
      <div className="section-heading">
        <div>
          <div className="eyebrow">
            <Layers size={15} /> ANTE ORIGINALS
          </div>
          <h1>Andar Bahar</h1>
        </div>
        <div className="tools">
          <button
            aria-label={sound ? "Mute sound" : "Enable sound"}
            onClick={toggleSound}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button
            aria-label="Andar Bahar rules"
            onClick={() => open("andar-guide")}
          >
            <Info />
          </button>
        </div>
      </div>
      <div className="game-layout">
        <div className="ab-felt" ref={tableRef} data-card-table>
          <div className="ab-centre">
            <small>Middle card</small>
            {middle != null ? <Card card={middle} /> : <Card back />}
          </div>
          <div className="ab-dealer">
            <Deck disabled={!live || busy} onDraw={draw} />
          </div>
          <div className="ab-lanes">
            {sides.map((name, i) => (
              <Lane
                key={name}
                side={name}
                cards={drawn.filter((_, j) => j % 2 === i)}
                selected={selected === name}
                winner={hand?.winner === name}
                arriving={frame?.card}
              />
            ))}
          </div>
          <p className="ab-call" role="status">
            {settled
              ? `${hand.winner} matches · ${round.status === "won" ? "You win" : "House wins"}`
              : frame
                ? `Dealing to ${sides[(drawn.length - 1) % 2]}`
                : live
                  ? `${next} draws next`
                  : "Choose the side that will match the middle rank."}
          </p>
        </div>
        <aside className="slip">
          <h2>
            {settled ? "Round receipt" : live ? "Your round" : "Bet slip"}
          </h2>
          {!round && (
            <>
              <label htmlFor="ab-stake">
                Bet amount <small>PTS</small>
              </label>
              <input
                id="ab-stake"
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
              <div
                className="ab-choices"
                role="group"
                aria-label="Choose your side"
              >
                {sides.map((name) => (
                  <button
                    key={name}
                    aria-pressed={name === side}
                    onClick={() => setSide(name)}
                  >
                    {name}
                    <small>
                      {current?.options.find((o) => o.side === name)
                        ?.multiplier ?? "—"}
                      ×
                    </small>
                  </button>
                ))}
              </div>
            </>
          )}
          <dl>
            {round && (
              <>
                <div>
                  <dt>Your side</dt>
                  <dd>{selected}</dd>
                </div>
                <div>
                  <dt>Bet placed</dt>
                  <dd>{points(round.stake)} pts</dd>
                </div>
              </>
            )}
            {!round && (
              <div>
                <dt>Win chance</dt>
                <dd>{price?.chance ?? "—"}</dd>
              </div>
            )}
            <div>
              <dt>{settled ? "Returned" : "Total on win"}</dt>
              <dd>
                {settled
                  ? points(round.paid) + " pts"
                  : round
                    ? points(round.gross) + " pts"
                    : price
                      ? points(price.gross) + " pts"
                      : "—"}
              </dd>
            </div>
          </dl>
          {error && !round && (
            <p role="alert">
              {error}{" "}
              <button onClick={() => setRevision((n) => n + 1)}>Retry</button>
            </p>
          )}
          {!round && valid && +stake * 100 > maximum && (
            <p className="error">
              Choose a bet within your balance and daily limit.
            </p>
          )}
          {!round ? (
            <button
              className="gold wide"
              disabled={busy || !price || !valid || +stake * 100 > maximum}
              onClick={place}
            >
              Place bet
            </button>
          ) : settled ? (
            <button
              className="gold wide"
              onClick={() => {
                setDismissed(round.id);
                setSide(null);
                setOffer(null);
              }}
            >
              New bet
            </button>
          ) : (
            <>
              <button
                className="gold wide"
                onClick={() => setAutomatic((v) => !v)}
              >
                {automatic ? <Pause size={16} /> : <Play size={16} />}{" "}
                {automatic ? "Pause deal" : "Resume deal"}
              </button>
              {!automatic && (
                <button
                  className="secondary wide"
                  disabled={busy}
                  onClick={draw}
                >
                  Deal next card
                </button>
              )}
            </>
          )}
        </aside>
      </div>
      {drawn.length > 0 && (
        <details className="ab-record">
          <summary>
            Deal history · {drawn.length}{" "}
            {drawn.length === 1 ? "card" : "cards"}
          </summary>
          <ol>
            {drawn.map((card, i) => (
              <li key={card}>
                <small>
                  {i + 1} · {sides[i % 2]}
                </small>
                <Card card={card} />
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
export function AndarGuide() {
  return (
    <>
      <div className="modal-icon">
        <Layers />
      </div>
      <h2>Andar Bahar rules</h2>
      <ol>
        <li>
          One card from a fresh 52-card deck is set face up in the middle. Pick
          Andar or Bahar and bet 1–500 play points.
        </li>
        <li>
          The dealer alternates one card at a time, starting with Andar. The
          first pile to receive the middle card’s rank wins. Any suit counts.
        </li>
        <li>
          A winning Andar bet returns 1.90× the stake. A winning Bahar bet
          returns 2.00×. Both amounts include the stake.
        </li>
      </ol>
      <p>
        Pause the deal to step through it. Tap or swipe up on the deck for one
        card, or resume to let the dealer continue.
      </p>
    </>
  );
}
