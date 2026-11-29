CREATE TABLE IF NOT EXISTS pockets (
 id text PRIMARY KEY, opening bigint NOT NULL DEFAULT 0, balance bigint NOT NULL CHECK(balance>=0)
);
INSERT INTO pockets(id,opening,balance) VALUES ('house',10000000000,10000000000),('demo-credits',10000000000,10000000000) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS players (
 id text PRIMARY KEY REFERENCES pockets(id), session_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL,
 refilled_on date, limit_day date, loss_limit bigint NOT NULL DEFAULT 100000 CHECK(loss_limit>=0)
);
CREATE TABLE IF NOT EXISTS ledger (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, source text NOT NULL REFERENCES pockets(id),
 destination text NOT NULL REFERENCES pockets(id), amount bigint NOT NULL CHECK(amount>0),
 reason text NOT NULL, reference text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), CHECK(source<>destination)
);
CREATE TABLE IF NOT EXISTS quotes (
 id text PRIMARY KEY, player_id text UNIQUE NOT NULL REFERENCES players(id), pattern text NOT NULL,
 stake bigint NOT NULL, gross bigint NOT NULL, expires_at timestamptz NOT NULL, rules_version integer NOT NULL
);
CREATE TABLE IF NOT EXISTS rounds (
 id text PRIMARY KEY REFERENCES pockets(id), player_id text NOT NULL REFERENCES players(id), pattern text NOT NULL,
 house_pattern text NOT NULL, stake bigint NOT NULL, gross bigint NOT NULL, flips text NOT NULL DEFAULT '',
 version integer NOT NULL DEFAULT 0, status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','won','lost','cashed')),
 paid bigint NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), settled_at timestamptz,
 rules_version integer NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active_round ON rounds(player_id) WHERE status='active';
CREATE INDEX IF NOT EXISTS player_rounds ON rounds(player_id,created_at DESC);
CREATE TABLE IF NOT EXISTS requests (
 player_id text NOT NULL REFERENCES players(id), key text NOT NULL, command_hash text NOT NULL,
 PRIMARY KEY(player_id,key)
);

-- Defaults preserve historical and in-progress Penney rounds on upgrade.
ALTER TABLE rounds ADD COLUMN IF NOT EXISTS game text NOT NULL DEFAULT 'penney-table';
ALTER TABLE rounds ADD COLUMN IF NOT EXISTS locked_die smallint NOT NULL DEFAULT 0;
ALTER TABLE rounds ADD COLUMN IF NOT EXISTS rolled_dice smallint[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS dice_deals (
 player_id text PRIMARY KEY REFERENCES players(id), id text UNIQUE NOT NULL,
 faces smallint[] NOT NULL CHECK(cardinality(faces)=3),
 stake bigint NOT NULL CHECK(stake BETWEEN 100 AND 50000),
 expires_at timestamptz NOT NULL
);

ALTER TABLE rounds ADD COLUMN IF NOT EXISTS blackjack_state jsonb;
DO $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='rounds'::regclass AND conname='rounds_status_v2') THEN
  ALTER TABLE rounds DROP CONSTRAINT IF EXISTS rounds_status_check,
   ADD CONSTRAINT rounds_status_v2 CHECK(status IN ('active','won','lost','cashed','push'));
 END IF;
END $$;

ALTER TABLE rounds ADD COLUMN IF NOT EXISTS andar_bahar_state jsonb;
CREATE TABLE IF NOT EXISTS andar_offers (
 player_id text PRIMARY KEY REFERENCES players(id), id text UNIQUE NOT NULL,
 middle smallint NOT NULL CHECK(middle BETWEEN 0 AND 51),
 stake bigint NOT NULL CHECK(stake BETWEEN 100 AND 50000)
);
