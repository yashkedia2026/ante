import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronUp } from "lucide-react";

const swipeDistance = 56;

export function CoinReel({ round, live, busy, motion, onFlip }) {
  const gesture = useRef(null);
  const [offset, setOffset] = useState(0);
  const flips = round?.flips || "";
  const coin = useRef(null);
  const spin = useRef(null);
  const face = (motion?.result?.flips || flips).slice(-1) || "H";
  const phase = motion?.phase || "rest";

  useLayoutEffect(() => {
    const node = coin.current;
    // Read the actual angle so a slow request can land smoothly mid-revolution.
    const matrix = new DOMMatrixReadOnly(getComputedStyle(node).transform);
    const angle = (Math.atan2(matrix.m23, matrix.m22) * 180) / Math.PI;
    spin.current?.cancel();
    if (!motion || motion.reduced) return;
    const landing = phase === "landing";
    const target = face === "H" ? 0 : 180;
    const distance = landing ? 360 + ((target - angle + 360) % 360) : 360;
    spin.current = node.animate(
      [
        { transform: `rotateX(${angle}deg)` },
        { transform: `rotateX(${angle + distance}deg)` },
      ],
      {
        duration: landing ? 460 : 290,
        iterations: landing ? 1 : Infinity,
        easing: landing ? "cubic-bezier(.16,.48,.27,1)" : "linear",
        fill: "forwards",
      },
    );
  }, [motion, phase, face]);
  useEffect(() => () => spin.current?.cancel(), []);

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

  function end(event) {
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
    setOffset(0);
    onFlip(Math.min(100, up));
  }

  return (
    <div
      className={"coin-stage" + (live ? " swipe-enabled" : "")}
      onTouchStart={start}
      onTouchMove={move}
      onTouchEnd={end}
      onTouchCancel={reset}
    >
      <div
        className="coin-scene"
        data-phase={phase}
        style={{
          "--grip-y": `${-(motion?.lift ?? offset) * 0.17}px`,
          "--grip-tilt": `${-(motion?.lift ?? offset) * 0.26}deg`,
        }}
      >
        <div className="coin-shadow" aria-hidden="true" />
        <div className="coin-flight">
          <div
            ref={coin}
            className="minted-coin"
            role="img"
            aria-label={
              phase === "air"
                ? "Coin in flight"
                : face === "H"
                  ? "Heads"
                  : "Tails"
            }
            style={{ transform: `rotateX(${face === "H" ? 0 : 180}deg)` }}
          >
            {[-2, 0, 2].map((z) => (
              <i
                key={z}
                className="coin-edge"
                style={{ transform: `translateZ(${z}px)` }}
              />
            ))}
            <span className="coin-face heads" aria-hidden="true">
              H
            </span>
            <span className="coin-face tails" aria-hidden="true">
              T
            </span>
          </div>
        </div>
      </div>
      {live && (
        <span className="swipe-hint" aria-hidden="true">
          <ChevronUp size={15} />
          {busy
            ? "Flipping…"
            : offset >= swipeDistance
              ? "Release to flip"
              : "Swipe up to flip"}
        </span>
      )}
    </div>
  );
}
