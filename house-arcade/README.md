# Ante Originals

Ante is a local, single-player casino arcade for free, nonredeemable points. Penney’s Game is playable. The other four lobby cards preview future games.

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

This build is for local play with guest sessions. Public deployment, managed account sign-in, independent security review, disaster-recovery exercises and real-money payment operations are outside this release.
