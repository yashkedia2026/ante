import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BookOpen,
  ChevronRight,
  Coins,
  History,
  House,
  LayoutGrid,
  Menu,
  Play,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Spade,
  Wallet,
  X,
} from "lucide-react";
import "@fontsource/barlow-condensed/latin-600.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource-variable/dm-sans/wght.css";
import { api, games, points } from "./api";
import { setTableSound } from "./tableSound";
import { Table } from "./Table";
import { BlackjackArt, BlackjackGuide, BlackjackTable } from "./BlackjackTable";
import { AndarArt, AndarBaharTable, AndarGuide } from "./AndarBaharTable";
import { DiceTable } from "./DiceTable";
import "./style.css";

const labels = {
  lobby: "Casino lobby",
  originals: "Ante Originals",
  table: "Penney’s Game",
  "lock-roll": "Lock & Roll",
  blackjack: "Blackjack",
  "andar-bahar": "Andar Bahar",
  bets: "My bets",
  wallet: "Wallet",
};
function currentPage() {
  const route = window.location.hash.slice(1);
  return Object.hasOwn(labels, route) ? route : "lobby";
}
function Brand() {
  return (
    <span className="brand">
      <img src="/ante.svg" alt="" />
      ante<span>.</span>
    </span>
  );
}
function Modal({ title, close, children }) {
  const el = useRef();
  useEffect(() => {
    const node = el.current;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      className="modal"
      ref={el}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === el.current) close();
      }}
    >
      <div className="modal-body">
        <button className="close" aria-label="Close" onClick={close}>
          <X size={20} />
        </button>
        {children}
      </div>
    </dialog>
  );
}
const tabs = [
  ["lobby", House, "Casino lobby"],
  ["originals", LayoutGrid, "Originals"],
  ["bets", History, "My bets"],
  ["wallet", Wallet, "Wallet"],
];
function BetList({ state, compact = false, go }) {
  const rows = state
    ? [...(state.active ? [state.active] : []), ...state.history]
    : [];
  return (
    <section className="recent">
      <div className="section-heading">
        <h2>
          <History /> {compact ? "Recent bets" : "My bets"}
        </h2>
        {compact && rows.length > 0 && (
          <button className="text-button" onClick={() => go("bets")}>
            View all
          </button>
        )}
      </div>
      {!rows.length ? (
        <div className="empty-box">
          <span className="empty-icon">
            <History />
          </span>
          <div>
            <strong>Your table history lives here</strong>
            <p>Place your first bet to see the stake, result and payout.</p>
          </div>
        </div>
      ) : (
        <div className="listbox">
          {rows.slice(0, compact ? 3 : 35).map((r) => (
            <div className="bet-row" key={r.id}>
              <span>
                <strong>
                  {games.find((g) => g.id === r.game)?.name || labels.table}
                </strong>
                <small>
                  {r.andarBahar
                    ? r.andarBahar.side +
                      " bet · " +
                      (r.andarBahar.winner
                        ? r.andarBahar.winner + " matched"
                        : "In play")
                    : r.blackjack
                      ? r.blackjack.hands.map((h) => h.total).join(" / ") +
                        " vs " +
                        r.blackjack.dealerTotal
                      : r.dice
                        ? r.dice.rolled?.length
                          ? [r.dice.face, ...r.dice.rolled].join(" + ") +
                            " = " +
                            r.dice.total
                          : "Locked " + r.dice.face
                        : r.pattern + " vs " + r.house}{" "}
                  ·{" "}
                  {new Date(r.created).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </small>
              </span>
              <span>{points(r.stake)} pts</span>
              <span className={r.net > 0 ? "positive" : ""}>
                {r.status === "active"
                  ? "In play"
                  : r.status === "cashed"
                    ? "Cash out"
                    : r.status === "push"
                      ? "Push"
                      : r.status === "won"
                        ? "Win"
                        : "Loss"}
                <small>
                  {r.status === "active"
                    ? "Open round"
                    : points(r.paid) + " pts returned"}
                </small>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
function Collection({ play, preview, expanded = false }) {
  const [filter, setFilter] = useState("all");
  return (
    <section className="collection">
      <div className="section-heading">
        <h2>
          <Spade className="gold-icon" /> Ante Originals
        </h2>
        <div className="filter">
          <SlidersHorizontal size={15} />
          <select
            aria-label="Filter games"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All games</option>
            <option value="play">Playable</option>
            <option value="preview">Previews</option>
          </select>
        </div>
      </div>
      <div className={"cards " + (expanded ? "expanded" : "")}>
        {games
          .filter(
            (g) =>
              filter === "all" || (filter === "play" ? !!g.route : !g.route),
          )
          .map((g) => (
            <button
              className="game-card"
              key={g.id}
              onClick={() => (g.route ? play(g.route) : preview(g.id))}
            >
              <div className="card-art">
                {g.id === "andar-bahar" ? (
                  <AndarArt />
                ) : g.id === "blackjack" ? (
                  <BlackjackArt />
                ) : (
                  <img src={"/art/" + g.id + ".webp"} alt="" />
                )}
                <span className={"card-tag " + (g.route ? "live" : "")}>
                  {g.route ? "PLAY NOW" : "PREVIEW"}
                </span>
              </div>
              <div className="card-copy">
                <strong>{g.name}</strong>
                <span>{g.type}</span>
              </div>
            </button>
          ))}
      </div>
    </section>
  );
}
function WalletPage({ state, open }) {
  const reasons = {
    welcome: "Welcome credit",
    refill: "Daily refill",
    payout: "Round payout",
    stake: "Bet placed",
  };
  return (
    <section>
      <div className="section-heading">
        <h1>Wallet</h1>
      </div>
      <div className="wallet-box">
        <div>
          <div className="eyebrow">
            <Coins size={15} /> PLAY POINTS
          </div>
          <strong>{points(state.balance)}</strong>
          <p>Available balance</p>
        </div>
        <button className="gold" onClick={() => open("refill")}>
          <Plus size={17} /> Add points
        </button>
      </div>
      <div className="section-heading">
        <h2>Transactions</h2>
        <button className="text-button" onClick={() => open("limits")}>
          Daily limit
        </button>
      </div>
      <div className="listbox">
        {state.entries.map((e, i) => (
          <div className="bet-row" key={i}>
            <span>
              <strong>{reasons[e.reason] || e.reason}</strong>
              <small>{new Date(e.created).toLocaleString()}</small>
            </span>
            <strong className={e.amount > 0 ? "positive" : ""}>
              {e.amount > 0 ? "+" : ""}
              {points(e.amount)} pts
            </strong>
          </div>
        ))}
      </div>
    </section>
  );
}
function App() {
  const [page, setPage] = useState(currentPage),
    [drawer, setDrawer] = useState(false),
    [modal, setModal] = useState(""),
    [state, setState] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [limit, setLimit] = useState(""),
    [sound, setSound] = useState(false),
    [boot, setBoot] = useState(0);
  const locked = useRef(false),
    pending = useRef(null);
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        await api("session", {});
        const s = await api("state");
        if (mounted) {
          setState(s);
          setError("");
        }
      } catch (e) {
        if (mounted) setError(e.message);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [boot]);
  useEffect(() => {
    const sync = () => {
      setPage(currentPage());
      setDrawer(false);
      setModal("");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  useEffect(() => {
    document.title = "Ante · " + labels[page];
  }, [page]);
  useEffect(() => {
    if (!drawer) return;
    const esc = (e) => {
      if (e.key === "Escape") setDrawer(false);
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [drawer]);
  const go = (p) => {
    setDrawer(false);
    setModal("");
    window.location.hash = p;
  };
  const open = (m) => {
    setDrawer(false);
    setModal(m);
    if (m === "limits") setLimit(String((state?.limit || 0) / 100));
  };
  async function act(a, present) {
    if (locked.current) return null;
    locked.current = true;
    setBusy(true);
    setError("");
    const signature = JSON.stringify(a);
    if (pending.current?.signature !== signature)
      pending.current = { signature, key: crypto.randomUUID() };
    try {
      const s = await api("action", a, pending.current.key);
      pending.current = null;
      try {
        await present?.(s);
      } finally {
        setState(s);
      }
      return s;
    } catch (e) {
      setError(e.message);
      try {
        const s = await api("state");
        setState(s);
      } catch {}
      return null;
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  function toggleSound() {
    setTableSound(!sound);
    setSound(!sound);
  }
  const play = () => go("table");
  const preview = games.find((g) => g.id === modal);
  const active = state?.active;
  const activeRoute =
    games.find((g) => g.id === active?.game)?.route || "table";
  const GameTable = {
    blackjack: BlackjackTable,
    "andar-bahar": AndarBaharTable,
    "lock-roll": DiceTable,
    table: Table,
  }[page];
  const atTable = games.some((g) => g.route === page);
  return (
    <div className="app">
      {drawer && (
        <button
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setDrawer(false)}
        />
      )}
      <aside className={"sidebar " + (drawer ? "mobile-open" : "")}>
        <button
          className="brand-button"
          aria-label="Ante lobby"
          onClick={() => go("lobby")}
        >
          <Brand />
        </button>
        <div className="nav-area">
          <div className="side-label">CASINO</div>
          <nav>
            {tabs.map(([key, Icon, label]) => (
              <button
                key={key}
                aria-current={
                  page === key || (atTable && key === "originals")
                    ? "page"
                    : undefined
                }
                onClick={() => go(key)}
              >
                <Icon size={19} />
                {label}
              </button>
            ))}
          </nav>
          <div className="side-divider" />
          <div className="side-label">AT THE TABLE</div>
          <nav>
            <button
              onClick={() =>
                open(
                  page === "andar-bahar"
                    ? "andar-guide"
                    : page === "blackjack"
                      ? "blackjack-guide"
                      : page === "lock-roll"
                        ? "dice-guide"
                        : "guide",
                )
              }
            >
              <BookOpen size={19} /> How to play
            </button>
            <button onClick={() => open("limits")}>
              <ShieldCheck size={19} /> Play limits
            </button>
          </nav>
        </div>
        <div className="side-bottom">
          <span className="mini-emblem">
            <Spade size={16} />
          </span>
          <div>
            <b>Ante Arcade</b>
            <small>Play-points edition</small>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="crumb">
            <button
              className="menu"
              aria-label="Open navigation"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <span className="desktop-crumb">Casino</span>
            <ChevronRight className="desktop-crumb" size={14} />
            <strong>{labels[page]}</strong>
          </div>
          <div className="header-wallet">
            <button
              className="balance"
              aria-label="Open wallet"
              onClick={() => go("wallet")}
            >
              <Coins size={17} />
              <strong>{state ? points(state.balance) : "—"}</strong>
              <small>PTS</small>
            </button>
            <button
              className="add"
              onClick={() => open("refill")}
              aria-label="Add points"
            >
              <Plus size={15} />
              <span>Add points</span>
            </button>
          </div>
        </header>
        <main className="content">
          {error && (
            <div role="alert" className="notice">
              <span>{error}</span>
              {state ? (
                <button
                  aria-label="Dismiss message"
                  onClick={() => setError("")}
                >
                  <X size={16} />
                </button>
              ) : (
                <button
                  onClick={() => {
                    setError("");
                    setBoot((v) => v + 1);
                  }}
                >
                  Retry
                </button>
              )}
            </div>
          )}
          {page === "lobby" && (
            <>
              <section className="hero">
                <div className="hero-copy">
                  <div className="feature-label">
                    <span /> FEATURED ORIGINAL
                  </div>
                  <h1>Penney’s Game</h1>
                  <p>
                    Pick your pattern. Flip the coin.
                    <br />
                    Beat the house to the first match.
                  </p>
                  <button className="gold hero-button" onClick={play}>
                    <Play size={15} fill="currentColor" />
                    {active && activeRoute === "table"
                      ? "Resume game"
                      : "Play game"}
                  </button>
                </div>
                <div className="hero-sign">
                  <Spade size={13} /> ANTE ORIGINALS
                </div>
              </section>
              <Collection play={go} preview={open} />
              <BetList compact state={state} go={go} />
            </>
          )}
          {page === "originals" && (
            <Collection expanded play={go} preview={open} />
          )}
          {atTable &&
            (!state ? (
              !error && <p role="status">Opening your table…</p>
            ) : active && page !== activeRoute ? (
              <section className="slip">
                <h2>Open round · {labels[activeRoute]}</h2>
                <p>Finish your open round to start another game.</p>
                <button className="gold" onClick={() => go(activeRoute)}>
                  Resume {labels[activeRoute]}
                </button>
              </section>
            ) : (
              <GameTable
                key={page}
                sound={sound}
                toggleSound={toggleSound}
                state={state}
                act={act}
                busy={busy}
                go={go}
                open={open}
              />
            ))}
          {page === "wallet" &&
            (state ? (
              <WalletPage state={state} open={open} />
            ) : (
              !error && <p>Opening your wallet…</p>
            ))}
          {page === "bets" && <BetList state={state} go={go} />}
          <footer>
            <span>Ante Originals</span>
            <span>Free play points · No cash value</span>
          </footer>
        </main>
      </div>
      {modal && (
        <Modal
          key={modal}
          title={preview?.name || modal}
          close={() => setModal("")}
        >
          {preview ? (
            <>
              <img
                className="preview-art"
                src={"/art/" + preview.id + ".webp"}
                alt=""
              />
              <div className="eyebrow">IN DEVELOPMENT</div>
              <h2>{preview.name}</h2>
              <p>{preview.description}</p>
              <button className="secondary wide" onClick={() => setModal("")}>
                Back to the arcade
              </button>
            </>
          ) : modal === "andar-guide" ? (
            <AndarGuide />
          ) : modal === "blackjack-guide" ? (
            <BlackjackGuide />
          ) : modal === "dice-guide" ? (
            <>
              <div className="modal-icon">
                <BookOpen />
              </div>
              <h2>Lock &amp; Roll rules</h2>
              <ol>
                <li>
                  Drag one of the three dealt dice into the brass socket, or tap
                  it. Each choice shows its odds and total payout.
                </li>
                <li>
                  Lock your bet to roll the first die. If the final die can’t
                  bring the total to 12, the round ends.
                </li>
                <li>
                  If 12 is still possible, one of six faces wins. Take the
                  cash-out shown, or swipe the cup or tap Roll final die to play
                  for your original payout.
                </li>
                <li>
                  Double &amp; roll adds the same stake and rolls the final die.
                  The extra stake pays 5.76× if you hit 12. All payouts shown
                  include the returned stake.
                </li>
              </ol>
              <button className="gold wide" onClick={() => go("lock-roll")}>
                Open table
              </button>
            </>
          ) : modal === "guide" ? (
            <>
              <div className="modal-icon">
                <BookOpen />
              </div>
              <h2>How to play</h2>
              <p>
                Choose a three-flip pattern. The house reveals its strongest
                response and your possible return before you bet.
              </p>
              <ol>
                <li>Pick a pattern and wager 1–500 whole points.</li>
                <li>
                  Flip a fair coin. Each flip checks the latest three results,
                  including overlapping patterns.
                </li>
                <li>
                  Collect if your pattern lands first, or accept the current
                  cash-out offer between flips.
                </li>
              </ol>
              <p>
                Each pattern has a 96% theoretical return. A winning payout
                includes your original stake.
              </p>
              <button className="gold wide" onClick={play}>
                Open table
              </button>
            </>
          ) : modal === "refill" ? (
            <>
              <div className="modal-icon">
                <Coins />
              </div>
              <h2>Add play points</h2>
              <p>
                Collect a free 1,000-point refill once per UTC day. Points are
                for play only.
              </p>
              <dl>
                <div>
                  <dt>Current balance</dt>
                  <dd>{state ? points(state.balance) : "—"} pts</dd>
                </div>
              </dl>
              <button
                className="gold wide"
                disabled={!state?.refill || busy}
                onClick={async () => {
                  if (await act({ kind: "refill" })) setModal("");
                }}
              >
                {state?.refill
                  ? "Add 1,000 points"
                  : "Refill available at 00:00 UTC"}
              </button>
            </>
          ) : (
            <>
              <div className="modal-icon">
                <ShieldCheck />
              </div>
              <h2>Daily loss limit</h2>
              <p>
                New bets must fit your remaining limit. Today’s limit can be
                lowered immediately and resets to 1,000 points at 00:00 UTC.
              </p>
              <label htmlFor="limit">Limit in points</label>
              <input
                id="limit"
                type="number"
                min="0"
                max={(state?.limit || 0) / 100}
                value={limit}
                onChange={(e) => setLimit(e.target.value)}
              />
              <button
                className="gold wide"
                disabled={
                  busy ||
                  !state ||
                  !/^\d+$/.test(limit) ||
                  +limit > state.limit / 100
                }
                onClick={async () => {
                  if (await act({ kind: "limit", limit: Number(limit) }))
                    setModal("");
                }}
              >
                Save limit
              </button>
            </>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);
