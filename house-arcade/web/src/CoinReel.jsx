import React, { useRef, useState } from "react";
import { ChevronUp } from "lucide-react";

const swipeDistance = 56;

export function CoinReel({ round, live, busy, onFlip }) {
  const gesture = useRef(null);
  const [offset, setOffset] = useState(0);
  const flips = round?.flips || "";
  const initialCount = useRef(flips.length);
  const arrived = flips.length > initialCount.current;

  function reset() {
    gesture.current = null;
    setOffset(0);
  }

  function start(event) {
    if (!live || busy || event.touches.length !== 1) {
      reset();
      return;
    }
    const { identifier, clientX, clientY } = event.touches[0];
    gesture.current = { identifier, clientX, clientY, version: round.version };
  }

  function move(event) {
    if (!gesture.current) return;
    const touch = event.touches[0];
    if (
      !live ||
      busy ||
      event.touches.length !== 1 ||
      touch.identifier !== gesture.current.identifier
    ) {
      reset();
      return;
    }
    const up = gesture.current.clientY - touch.clientY;
    const across = Math.abs(gesture.current.clientX - touch.clientX);
    if (up < -12 || (across > 12 && across > up)) {
      reset();
      return;
    }
    setOffset(Math.min(100, Math.max(0, up)));
  }

  async function end(event) {
    const origin = gesture.current;
    gesture.current = null;
    if (!origin) return;
    const touch = Array.from(event.changedTouches).find(
      (t) => t.identifier === origin.identifier,
    );
    const up = touch ? origin.clientY - touch.clientY : 0;
    const across = touch ? Math.abs(origin.clientX - touch.clientX) : 0;
    if (
      !live ||
      busy ||
      round.version !== origin.version ||
      event.touches.length ||
      up < swipeDistance ||
      up < across * 1.4
    ) {
      setOffset(0);
      return;
    }
    setOffset(event.currentTarget.clientHeight);
    try {
      await onFlip();
    } finally {
      setOffset(0);
    }
  }

  return (
    <div
      className={"coin-stage" + (live ? " swipe-enabled" : "")}
      onTouchStart={start}
      onTouchMove={move}
      onTouchEnd={end}
      onTouchCancel={reset}
    >
      <div className="reel-window">
        <div
          key={flips.length}
          className="reel-track"
          data-dragging={!!gesture.current}
          style={{ "--swipe-offset": `${-offset}px` }}
        >
          <div className={"coin-frame" + (arrived ? " arrived" : "")}>
            <div className={"coin" + (arrived ? " turn" : "")}>
              {flips.slice(-1) || "H"}
            </div>
          </div>
        </div>
      </div>
      {live && (
        <span className="swipe-hint" aria-hidden="true">
          <ChevronUp size={15} />
          {busy
            ? "One moment…"
            : offset >= swipeDistance
              ? "Release to flip"
              : "Swipe up to flip"}
        </span>
      )}
    </div>
  );
}
