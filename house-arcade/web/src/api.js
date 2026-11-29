export async function api(path, body, key) {
  const options = {
    credentials: "same-origin",
    cache: "no-store",
    headers: {},
  };
  if (body !== undefined) {
    options.method = "POST";
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  if (key) options.headers["Idempotency-Key"] = key;
  const response = await fetch("/api/" + path, options);
  if (!response.headers.get("content-type")?.includes("application/json")) {
    throw new Error(
      "The game server is unavailable. Please try again shortly.",
    );
  }
  const data = await response.json().catch(() => {
    throw new Error(
      "The game server returned an incomplete response. Please retry.",
    );
  });
  if (!response.ok)
    throw new Error(data.error || "The table could not confirm your request.");
  return data;
}
export function points(cents) {
  return (cents / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
}
export const games = [
  {
    id: "penney-table",
    route: "table",
    name: "Penney’s Game",
    type: "Coin game",
    icon: "coins",
    description:
      "Pick three heads or tails. Race the house to the first matching pattern.",
  },
  {
    id: "lock-roll",
    name: "Lock & Roll",
    route: "lock-roll",
    type: "Dice game",
    description:
      "Lock a die, roll one, then cash out or play the final die for twelve.",
  },
  {
    id: "blackjack",
    route: "blackjack",
    name: "Blackjack",
    type: "Card game",
    description:
      "Play against the dealer. Get closer to 21 without going bust.",
  },
  {
    id: "andar-bahar",
    route: "andar-bahar",
    name: "Andar Bahar",
    type: "Card game",
    description: "Pick which pile will match the middle card first.",
  },
  {
    id: "numberline",
    name: "Numberline",
    type: "Number game",
    icon: "grid",
    description:
      "Place five numbers into five open slots as they are drawn. Finish in ascending order to beat the house.",
  },
  {
    id: "split-decision",
    name: "Split Decision",
    type: "Strategy",
    icon: "gem",
    description:
      "Split the gems into two piles and let the house pick. Alternate roles and collect the highest-scoring sets.",
  },
  {
    id: "switchyard",
    name: "Switchyard",
    type: "Logic game",
    icon: "route",
    description:
      "Set three track switches and route the trains. Meet the house delivery target to win.",
  },
  {
    id: "last-stone",
    name: "Last Stone",
    type: "Skill game",
    icon: "target",
    description:
      "Slide a curling stone into the house. Outscore your opponent across two ends.",
  },
];
