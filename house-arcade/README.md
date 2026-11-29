# Ante Originals

Ante is a local, single-player casino arcade for free, nonredeemable points. Penney’s Game, Lock & Roll, Blackjack and Andar Bahar are playable. The other four lobby cards preview future games.

## Run

Requires Node.js 22+, npm, and Go 1.23 or later. On a supported desktop, run the following from this directory.

```sh
npm ci
npm run build
npm start
```

For development, run `npm run dev` from this directory or the parent workspace. It builds the frontend, starts or reuses the local table, and rebuilds frontend changes while you work. Refresh the browser after a rebuild.

Open [the local casino lobby](http://127.0.0.1:4317). The launcher compiles the Go service, initializes a real PostgreSQL cluster on loopback port 55438 and creates a restricted database login for gameplay. It saves data and credentials in the private, ignored `.local` directory. Stop the launcher with Ctrl+C. Restart from the same directory to resume.

## Play

A browser gets a guest wallet with 1,000 points and one extra 1,000-point refill per UTC day. The guest session lasts 30 days. Clearing the browser cookie removes access to that guest wallet.

Choose three heads or tails and a whole-point stake between 1 and 500. The server quotes the house pattern and payout before accepting the bet. Flip one coin at a time. Once a flip has been revealed, you can take any positive cash-out offer. A settled result and its wallet movements appear under My bets and Wallet. Play limits lets you lower the daily net loss allowance.

In Lock & Roll, select one of three offered dice and confirm the quoted stake to roll the first fair die. If the locked face and that roll put 12 out of reach, the round ends. Otherwise the table shows the one winning face on the final die and its 1-in-6 chance. Cash out for one sixth of the locked gross payout, roll at the original stake, or double and roll. Doubling adds the original stake at a gross multiplier of 5.76 on the added points. An exact total of 12 pays the combined prize. The server rounds down to a hundredth of a point and settles each choice in one wallet transaction.

In Blackjack, place a point bet against the dealer. Hit, stand, double on the first two cards, or split equal-value cards once. The server shuffles six decks per round, checks for opening blackjacks and stands on soft 17. Naturals pay 3:2, other wins pay even money and pushes return the stake. Split aces receive one additional card each. The remaining shoe and dealer hole card stay server-side during play.

In Andar Bahar, the dealer exposes a middle card before the bet. Choose a side. Cards are drawn uniformly without replacement, alternating from Andar until the first rank match. Andar returns 1.90× the stake and Bahar returns 2.00×. Pause to reveal one card at a time. A reload restores the deal.

## Vercel

Set the Vercel project’s **Root Directory** to `house-arcade` and use the repository build settings in `vercel.json`. The React app and the Go function serve the same origin. The local PostgreSQL launcher is for development.

Connect a dedicated hosted PostgreSQL database to the project under **Storage**. In **Settings → Environment Variables**, verify that Production has `DATABASE_URL` or `POSTGRES_URL`, then redeploy. Use a TLS connection string from the provider. Configure a separate database for Preview deployments if enabling wallets on previews.

The hosted build applies `schema.sql` transactionally. For separate migration and runtime roles, provide `DATABASE_MIGRATION_URL` for the schema owner. Grant the runtime role the same gameplay privileges shown in `scripts/start.mjs`. Sessions use secure, HTTP-only cookies on the hosted site. An unauthenticated GET to `/api/state` returns JSON with status 401 when storage is ready. A JSON 503 identifies missing or unavailable storage.

## Backend

PostgreSQL owns the ledger, wallet balances, locked terms, round history, and idempotency records. Every ledger entry names a source and destination pocket. Opening a round debits the player and reserves the gross payout in the same transaction. A round version and a player row lock serialize competing commands. The database login used for gameplay has append-only ledger access. A reconciliation check runs at startup and every minute. A mismatch pauses new bets until reviewed and restarted.

The Go game engine generates each fair flip with the system cryptographic random source. It uses exact rational probabilities for every reachable sequence prefix. Gross win multipliers are 7.68, 3.84, or 2.88 depending on the matchup. All have a 96% theoretical return. Cash-outs use the conditional win probability times the locked gross prize, rounded down to a hundredth of a point.

The browser sends actions with its HTTP-only same-site session cookie. Mutating requests require the configured origin. The local server restricts Host, uses a content security policy, and only listens on loopback. The React frontend receives only the visible state of the round.

## Checks

```sh
go test ./...
go vet ./...
node --test tests/rounds.test.mjs
```

The Node integration tests run against the local server and create disposable guest wallets. They cover duplicate submissions, competing flips and cash-outs, wallet ownership, reconnects, refills and loss limits.

## Release scope

This is a play-points demo with guest sessions. Managed account sign-in, independent security review, disaster-recovery exercises and real-money payment operations are outside this release.
