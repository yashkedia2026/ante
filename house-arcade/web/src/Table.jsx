import React, { useEffect, useState } from "react";
import {
  ArrowLeft,
  Coins,
  Info,
  RotateCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import { api, points } from "./api";
import { CoinReel } from "./CoinReel";

function Tokens({ value, house = false }) {
  return (
    <div className={"tokens " + (house ? "house" : "")}>
      {[...value].map((v, i) => (
        <span key={i}>{v}</span>
      ))}
    </div>
  );
}

export function Table({ state, act, busy, go, open, sound, toggleSound }) {
  const [pattern, setPattern] = useState("HTH");
  const [stake, setStake] = useState("25");
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [last, setLast] = useState(null);
  const round = state.active || last;
  const live = state.active;
  const rule = state.rules[round?.pattern || pattern];
  useEffect(() => {
    let current = true;
    let timer;
    setQuote(null);
    setError("");
    if (round || !/^[1-9]\d*$/.test(stake) || +stake > 500) return;
    const debounce = setTimeout(async () => {
      try {
        const q = await api("quote", { pattern, stake: Number(stake) });
        if (current) {
          setQuote(q);
          timer = setTimeout(() => setRevision((v) => v + 1), 100000);
        }
      } catch (e) {
        if (current) setError(e.message);
      }
    }, 120);
    return () => {
      current = false;
      clearTimeout(debounce);
      clearTimeout(timer);
    };
  }, [pattern, stake, round?.id, revision]);
  async function command(kind) {
    if (busy) return;
    const a =
      kind === "place"
        ? { kind, quote: quote?.id }
        : { kind, round: live?.id, version: live?.version };
    const data = await act(a);
    if (data?.active) setLast(null);
    else if (data && live)
      setLast(data.history.find((r) => r.id === live.id) || null);
    else if (!data) setRevision((v) => v + 1);
    if (sound && data && kind === "flip") {
      try {
        const ctx = new AudioContext(),
          osc = ctx.createOscillator(),
          gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 540;
        gain.gain.setValueAtTime(0.035, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.11);
        osc.connect(gain).connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.12);
        osc.onended = () => ctx.close();
      } catch {}
    }
  }
  const face = round?.flips?.slice(-1) || "H";
  const settled = !!round && !live;
  const result =
    round?.status === "won"
      ? "You won"
      : round?.status === "cashed"
        ? "Cashed out"
        : "House wins";
  return (
    <section className="table-page">
      <button className="back" onClick={() => go("lobby")}>
        <ArrowLeft size={16} /> Casino lobby
      </button>
      <div className="section-heading">
        <div>
          <div className="eyebrow">
            <Coins size={14} /> ANTE ORIGINALS
          </div>
          <h1>Penney’s Game</h1>
        </div>
        <div className="tools">
          <button
            aria-label={sound ? "Mute sound" : "Enable sound"}
            onClick={toggleSound}
          >
            {sound ? <Volume2 /> : <VolumeX />}
          </button>
          <button aria-label="Game rules" onClick={() => open("guide")}>
            <Info />
          </button>
        </div>
      </div>
      <div className="game-layout">
        <div className="felt-table">
          <div className="matchup">
            <div>
              <small>YOU</small>
              <Tokens value={round?.pattern || pattern} />
            </div>
            <span className="versus">vs</span>
            <div>
              <small>HOUSE</small>
              <Tokens house value={round?.house || rule.house} />
            </div>
          </div>
          <CoinReel
            key={round?.id || "preview"}
            round={round}
            live={!!live}
            busy={busy}
            onFlip={() => command("flip")}
          />
          <div className="flip-history" aria-label="Flip history">
            {round?.flips ? (
              [...round.flips.slice(-14)].map((f, i, arr) => (
                <span
                  key={round.flips.length - arr.length + i}
                  className={
                    settled && round.status !== "cashed" && i >= arr.length - 3
                      ? "matched"
                      : ""
                  }
                >
                  {f}
                </span>
              ))
            ) : (
              <span className="empty-flips">Flip history appears here</span>
            )}
          </div>
          <p className="table-caption" aria-live="polite">
            {settled
              ? result + " · " + points(round.paid) + " pts returned"
              : live
                ? round.flips.length
                  ? "Flip " +
                    round.flips.length +
                    " · " +
                    (face === "H" ? "Heads" : "Tails")
                  : "Round open · flip the first coin"
                : "First matching pattern wins"}
          </p>
        </div>
        <aside className="slip">
          <h2>
            {settled ? "Round receipt" : live ? "Your round" : "Bet slip"}
          </h2>
          {!round && (
            <>
              <fieldset className="pattern-picker">
                <legend>
                  Your pattern <small>Tap to change</small>
                </legend>
                {Array.from(pattern, (face, index) => (
                  <button
                    key={index}
                    aria-label={`Position ${index + 1}: ${face === "H" ? "heads" : "tails"}. Toggle side.`}
                    onClick={() =>
                      setPattern(
                        pattern.slice(0, index) +
                          (face === "H" ? "T" : "H") +
                          pattern.slice(index + 1),
                      )
                    }
                  >
                    {face}
                  </button>
                ))}
              </fieldset>
              <label htmlFor="stake">
                Bet amount <small>PTS</small>
              </label>
              <input
                id="stake"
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
            <div>
              <dt>Win chance at start</dt>
              <dd>1 in {rule.oneIn}</dd>
            </div>
            <div>
              <dt>Payout multiplier</dt>
              <dd>{rule.multiplier}×</dd>
            </div>
            <div>
              <dt>{round ? "Bet placed" : "Total on win"}</dt>
              <dd>
                {round
                  ? points(round.stake)
                  : quote
                    ? points(quote.gross)
                    : "—"}{" "}
                pts
              </dd>
            </div>
            {round && (
              <div>
                <dt>{settled ? "Net result" : "Total on win"}</dt>
                <dd>
                  {settled
                    ? (round.net > 0 ? "+" : "") + points(round.net)
                    : points(round.gross)}{" "}
                  pts
                </dd>
              </div>
            )}
          </dl>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          {settled ? (
            <button className="gold wide" onClick={() => setLast(null)}>
              New bet
            </button>
          ) : live ? (
            <>
              <button
                className="gold wide"
                disabled={busy}
                onClick={() => command("flip")}
              >
                <RotateCw size={17} /> Flip next coin
              </button>
              <button
                className="secondary wide"
                disabled={busy || !live.flips || live.cash <= 0}
                onClick={() => command("cash")}
              >
                Cash out · {points(live.flips ? live.cash : 0)} pts
              </button>
            </>
          ) : (
            <button
              className="gold wide"
              disabled={
                !quote ||
                quote.pattern !== pattern ||
                quote.stake !== +stake * 100 ||
                busy ||
                quote.stake > state.balance
              }
              onClick={() => command("place")}
            >
              Place bet
            </button>
          )}
        </aside>
      </div>
    </section>
  );
}
