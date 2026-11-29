import { useEffect, useRef, useState } from "react";
import { startThrowSound } from "./tableSound";

// Present the throw locally while the single, authoritative action runs immediately.
export function useTableThrow(kind, sound) {
  const sequence = useRef(null);
  const [motion, setMotion] = useState(null);
  useEffect(
    () => () => {
      const turn = sequence.current;
      clearTimeout(turn?.timer);
      turn?.audio?.stop();
      sequence.current = null;
    },
    [],
  );

  async function toss(from, request, lift = 0) {
    if (sequence.current?.playing) return;
    clearTimeout(sequence.current?.timer);
    sequence.current?.audio?.stop();
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const started = performance.now();
    const turn = { playing: true, audio: startThrowSound(kind, sound) };
    sequence.current = turn;
    const flight = { from, lift, reduced, phase: "air" };
    setMotion(flight);
    let result;
    try {
      const data = await request();
      result = data?.active || data?.history[0];
      if (from.id && result?.id !== from.id)
        result = data?.history.find((r) => r.id === from.id);
    } finally {
      if (sequence.current === turn && !result) {
        turn.audio?.stop();
        sequence.current = null;
        setMotion(null);
      }
    }
    if (sequence.current !== turn || !result) return;
    function land() {
      setMotion({ ...flight, phase: "landing", result });
      turn.audio?.land(reduced);
      function finish() {
        setMotion(null);
        turn.playing = false;
        // With reduced motion the result is immediate, but the contact sound can decay.
        turn.timer = setTimeout(
          () => {
            turn.audio?.stop();
            sequence.current = null;
          },
          reduced ? 260 : 0,
        );
      }
      if (reduced) finish();
      else turn.timer = setTimeout(finish, 520);
    }
    if (reduced) land();
    else
      turn.timer = setTimeout(
        land,
        Math.max(0, 280 - (performance.now() - started)),
      );
    return result;
  }
  return { motion, toss };
}
