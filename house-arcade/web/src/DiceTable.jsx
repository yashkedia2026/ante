import React, { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronUp, Dices, Info, LockKeyhole } from "lucide-react";
import { api, points } from "./api";
import "./dice.css";

const pips = [
  [],
  [4],
  [0, 8],
  [0, 4, 8],
  [0, 2, 6, 8],
  [0, 2, 4, 6, 8],
  [0, 2, 3, 5, 6, 8],
];
function Die({ value }) {
  return (
    <span aria-label={String(value)} className="ivory-die">
      {Array.from({ length: 9 }, (_, i) => (
        <i key={i} className={pips[value].includes(i) ? "pip" : ""} />
      ))}
    </span>
  );
}
function Cup({ busy, roll }) {
  const finger = useRef(null);
  const [lift, setLift] = useState(0);
  function cancel() {
    finger.current = null;
    setLift(0);
  }
  function finish(e) {
    const start = finger.current;
    cancel();
    if (!start || e.touches.length || busy) return;
    const p = Array.from(e.changedTouches).find(
      (t) => t.identifier === start.identifier,
    );
    if (
      p &&
      start.y - p.clientY >= 48 &&
      start.y - p.clientY > Math.abs(p.clientX - start.x) * 1.4
    )
      roll();
  }
  return (
    <div
      className="cup-control"
      onTouchStart={(e) => {
        if (e.touches.length !== 1 || busy) {
          cancel();
          return;
        }
        const t = e.touches[0];
        finger.current = {
          identifier: t.identifier,
          x: t.clientX,
          y: t.clientY,
        };
      }}
      onTouchMove={(e) => {
        const first = finger.current,
          t = e.touches[0];
        if (!first) return;
        if (
          busy ||
          e.touches.length !== 1 ||
          first.identifier !== t.identifier
        ) {
          cancel();
          return;
        }
        const up = first.y - t.clientY;
        if (up < -12 || Math.abs(t.clientX - first.x) > Math.max(12, up)) {
          cancel();
          return;
        }
        setLift(Math.max(0, Math.min(68, up)));
      }}
      onTouchEnd={finish}
      onTouchCancel={cancel}
    >
      <div
        aria-hidden="true"
        className={"leather-cup " + (busy ? "rolling" : "")}
        style={{ "--lift": -lift + "px" }}
      >
        <span>ANTE</span>
      </div>
      <small className="cup-hint">
        <ChevronUp size={14} />{" "}
        {lift >= 48 ? "Release to roll" : "Swipe up to roll"}
      </small>
    </div>
  );
}
export function DiceTable({ state, act, busy, go, open }) {
  const [stake, setStake] = useState("25"),
    [offer, setOffer] = useState(null),
    [err, setErr] = useState(""),
    [revision, setRevision] = useState(0);
  const [selected, select] = useState(0),
    [drag, setDrag] = useState(null),
    [lastId, setLastId] = useState(null);
  const socket = useRef(null),
    pointer = useRef(null);
  const live = state.active;
  const round = live || state.history.find((r) => r.id === lastId);
  const validStake = /^[1-9]\d{0,2}$/.test(stake) && +stake <= 500;
  useEffect(() => {
    if (live) setLastId(live.id);
  }, [live?.id]);
  useEffect(() => {
    let keep = true,
      timer;
    setErr("");
    setOffer(null);
    if (round || !validStake) return;
    const debounce = setTimeout(async () => {
      try {
        const data = await api("dice-deal", { stake: +stake });
        if (keep) {
          setOffer(data);
          select((old) => (data.options.some((o) => o.face === old) ? old : 0));
          timer = setTimeout(() => setRevision((n) => n + 1), 105000);
        }
      } catch (e) {
        if (keep) setErr(e.message);
      }
    }, 100);
    return () => {
      keep = false;
      clearTimeout(debounce);
      clearTimeout(timer);
    };
  }, [stake, round?.id, revision, validStake]);
  const option =
    round?.dice ||
    offer?.options.find((o) => o.face === (drag?.face || selected));
  const price = round?.gross ?? option?.gross;
  function begin(e, face) {
    if (!e.isPrimary || e.button !== 0 || busy || round) {
      pointer.current = null;
      setDrag(null);
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    pointer.current = { id: e.pointerId, x: e.clientX, y: e.clientY, face };
    setDrag({ face, moved: false });
  }
  function move(e) {
    const p = pointer.current;
    if (!p || p.id !== e.pointerId) return;
    const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y) > 7;
    if (!moved && !p.moved) return;
    p.moved = true;
    const under = document
      .elementFromPoint(e.clientX, e.clientY)
      ?.closest("[data-face]");
    if (under) p.face = Number(under.dataset.face);
    setDrag({ face: p.face, moved: true, x: e.clientX, y: e.clientY });
  }
  function finish(e) {
    const p = pointer.current;
    pointer.current = null;
    setDrag(null);
    if (!p || p.id !== e.pointerId) return;
    const box = socket.current.getBoundingClientRect();
    const inside =
      e.clientX >= box.left &&
      e.clientX <= box.right &&
      e.clientY >= box.top &&
      e.clientY <= box.bottom;
    if (
      inside ||
      (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= 7)
    )
      select(p.face);
  }
  async function place() {
    if (!offer || !selected || busy) return;
    const data = await act({ kind: "place", quote: offer.id, die: selected });
    if (data?.active) setLastId(data.active.id);
    else setRevision((n) => n + 1);
  }
  async function roll() {
    if (!live || busy) return;
    setLastId(live.id);
    await act({ kind: "roll", round: live.id, version: live.version });
  }
  function newBet() {
    setOffer(null);
    select(0);
    setLastId(null);
  }
  return (
    <section className="table-page">
      <button className="back" onClick={() => go("lobby")}>
        <ArrowLeft size={16} /> Casino lobby
      </button>
      <div className="section-heading">
        <div>
          <div className="eyebrow">
            <Dices size={15} /> ANTE ORIGINALS
          </div>
          <h1>Lock &amp; Roll</h1>
        </div>
        <div className="tools">
          <button
            aria-label="Dice game rules"
            onClick={() => open("dice-guide")}
          >
            <Info />
          </button>
        </div>
      </div>
      <div className="game-layout">
        <div className="dice-felt">
          <div className="target-line">
            <span /> TARGET <b>12</b>
            <span />
          </div>
          {!round ? (
            <>
              <div className="dice-rack" aria-label="Offered dice">
                {offer?.options.map((o) => (
                  <button
                    key={o.face}
                    data-face={o.face}
                    aria-label={"Lock die " + o.face}
                    aria-pressed={selected === o.face}
                    onPointerDown={(e) => begin(e, o.face)}
                    onPointerMove={move}
                    onPointerUp={finish}
                    onPointerCancel={() => {
                      pointer.current = null;
                      setDrag(null);
                    }}
                    onClick={(e) => {
                      if (e.detail === 0) select(o.face);
                    }}
                  >
                    <Die value={o.face} />
                  </button>
                ))}
                {!offer && (
                  <small>
                    {validStake
                      ? err
                        ? "Deal unavailable"
                        : "Dealing…"
                      : "Enter a bet from 1 to 500 points."}
                  </small>
                )}
              </div>
              <div
                ref={socket}
                className={"brass-socket " + (drag?.moved ? "ready" : "")}
              >
                {selected ? (
                  <Die value={selected} />
                ) : (
                  <LockKeyhole aria-label="Brass socket" size={25} />
                )}
              </div>
              <p className="dice-instruction">
                {selected
                  ? "Die selected · confirm your bet"
                  : "Drag a die into the socket, or tap to select it."}
              </p>
              {drag?.moved && (
                <span
                  aria-hidden="true"
                  className="drag-die"
                  style={{ left: drag.x, top: drag.y }}
                >
                  <Die value={drag.face} />
                </span>
              )}
            </>
          ) : live ? (
            <>
              <div className="locked-face">
                <Die value={option.face} />
                <span>Locked die</span>
              </div>
              <Cup busy={busy} roll={roll} />
              <p className="dice-instruction">
                Roll {option.need} with the other two dice.
              </p>
            </>
          ) : (
            <>
              <div className="throw-result">
                {[option.face, ...option.rolled].map((f, i) => (
                  <div key={i}>
                    <Die value={f} />
                    <small>{i === 0 ? "Locked" : "Rolled"}</small>
                  </div>
                ))}
              </div>
              <div className="dice-result" role="status">
                <strong>{option.total}</strong>
                <span>
                  {round.status === "won" ? "You hit 12" : "House wins"}
                </span>
              </div>
            </>
          )}
          <div className="dice-preview" aria-live="polite">
            {option ? (
              <>
                Need <b>{option.need}</b> · {option.chance} ·{" "}
                <b>{option.multiplier}×</b>
              </>
            ) : (
              "Select a die to see its odds"
            )}
          </div>
        </div>
        <aside className="slip">
          <h2>
            {round ? (live ? "Your round" : "Round receipt") : "Bet slip"}
          </h2>
          {!round && (
            <>
              <label htmlFor="dice-stake">
                Bet amount <small>PTS</small>
              </label>
              <input
                id="dice-stake"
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
                    className={+stake === n ? "chosen" : ""}
                    key={n}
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
              <dt>{round ? "Locked die" : "Selected die"}</dt>
              <dd>{option?.face || "—"}</dd>
            </div>
            <div>
              <dt>Win chance</dt>
              <dd>{option?.chance || "—"}</dd>
            </div>
            <div>
              <dt>Total on win</dt>
              <dd>{price != null ? points(price) : "—"} pts</dd>
            </div>
            {round && (
              <div>
                <dt>Bet placed</dt>
                <dd>{points(round.stake)} pts</dd>
              </div>
            )}
            {round && !live && (
              <div>
                <dt>Net result</dt>
                <dd>
                  {round.net > 0 ? "+" : ""}
                  {points(round.net)} pts
                </dd>
              </div>
            )}
          </dl>
          {err && (
            <p role="alert" className="error">
              {err}{" "}
              <button onClick={() => setRevision((n) => n + 1)}>Retry</button>
            </p>
          )}
          {!round ? (
            <button
              className="gold wide"
              disabled={
                busy ||
                !validStake ||
                !selected ||
                !option ||
                !offer ||
                offer.stake !== +stake * 100 ||
                offer.stake > state.balance ||
                !!drag
              }
              onClick={place}
            >
              Lock die &amp; place bet
            </button>
          ) : live ? (
            <button className="gold wide" disabled={busy} onClick={roll}>
              <Dices size={18} /> Roll dice
            </button>
          ) : (
            <button className="gold wide" onClick={newBet}>
              New bet
            </button>
          )}
        </aside>
      </div>
    </section>
  );
}
