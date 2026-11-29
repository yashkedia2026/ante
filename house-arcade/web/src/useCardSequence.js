import { useEffect, useRef, useState } from "react";
import { playCardSlide } from "./tableSound";

// Stage confirmed cards before publishing the new wallet, controls and receipt.
export function useCardSequence(sound) {
  const [frame, setFrame] = useState(null);
  const tableRef = useRef(null);
  function showTable() {
    if (!tableRef.current || !window.matchMedia("(max-width:760px)").matches)
      return;
    const bounds = tableRef.current.getBoundingClientRect();
    if (bounds.top < 52 || bounds.bottom > window.innerHeight)
      tableRef.current.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "instant"
          : "smooth",
      });
  }
  const mounted = useRef(false),
    wake = useRef(null),
    audio = useRef(sound);
  audio.current = sound;
  useEffect(() => {
    mounted.current = true;
    const hidden = () => {
      if (document.hidden) wake.current?.();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      mounted.current = false;
      wake.current?.();
      document.removeEventListener("visibilitychange", hidden);
    };
  }, []);
  async function present(frames) {
    for (const card of frames) {
      if (!mounted.current || document.hidden) break;
      setFrame(card);
      if (audio.current) playCardSlide();
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      await new Promise((done) => {
        const finish = () => {
          clearTimeout(timer);
          wake.current = null;
          done();
        };
        const timer = setTimeout(finish, reduced ? 170 : card.duration || 540);
        wake.current = finish;
      });
    }
    if (mounted.current) setFrame(null);
  }
  return { frame, present, tableRef, showTable };
}
