import React, { useRef, useLayoutEffect } from "react";
import "./cards.css";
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
export function Card({ card, back = false, motion = "" }) {
  const element = useRef(null);
  useLayoutEffect(() => {
    if (
      motion !== "card-incoming" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    )
      return;
    const card = element.current;
    const source = card
      .closest("[data-card-table]")
      ?.querySelector("[data-card-origin]");
    if (!source) return;
    // Measure the resting slot before starting the flight from the actual shoe.
    card.classList.remove("card-incoming");
    const from = source.getBoundingClientRect(),
      to = card.getBoundingClientRect();
    card.style.setProperty(
      "--deal-x",
      from.left + from.width / 2 - to.left - to.width / 2 + "px",
    );
    card.style.setProperty(
      "--deal-y",
      from.top + from.height / 2 - to.top - to.height / 2 + "px",
    );
    card.classList.add("card-incoming");
  }, [motion]);
  if (back)
    return (
      <span
        ref={element}
        className={`playing-card card-back ${motion}`}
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
      ref={element}
      className={
        "playing-card card-front" + (suit % 2 ? " red-suit " : " ") + motion
      }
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
