import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";

process.umask(0o077);
const dir = resolve(process.env.ANTE_DATA_DIR || ".local");
mkdirSync(dir, { recursive: true, mode: 0o700 });
function secret(filename) {
  const path = resolve(dir, filename);
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString("hex"), {
      flag: "wx",
      mode: 0o600,
    });
  return readFileSync(path, "utf8");
}
function build(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    env: { ...process.env, GOCACHE: resolve(dir, "go-cache") },
  });
  if (result.status !== 0) throw new Error("Build failed");
}
if (!existsSync("dist/index.html")) build("npm", ["run", "build"]);
const binary = resolve(dir, "ante");
build("go", ["build", "-o", binary, "./cmd/ante"]);
const port = Number(process.env.ANTE_DB_PORT || 55438);
const password = secret("db-owner.key");
const runtimePassword = secret("db-app.key");
const dbPath = resolve(dir, "postgres");
const pg = new EmbeddedPostgres({
  databaseDir: dbPath,
  port,
  user: "ante_owner",
  password,
  authMethod: "scram-sha-256",
  persistent: true,
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  postgresFlags: ["-h", "127.0.0.1", "-k", dir],
  onLog: (message) => {
    if (/FATAL|PANIC/.test(message)) console.error(message);
  },
});
let started = false;
let child;
try {
  if (!existsSync(resolve(dbPath, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  started = true;
  const owner = pg.getPgClient("postgres", "127.0.0.1");
  await owner.connect();
  try {
    await owner.query(readFileSync("schema.sql", "utf8"));
    const role = await owner.query(
      "SELECT 1 FROM pg_roles WHERE rolname='ante_app'",
    );
    if (!role.rowCount) {
      if (!/^[a-f0-9]{64}$/.test(runtimePassword))
        throw new Error("Invalid runtime credential format");
      await owner.query(
        "CREATE ROLE ante_app LOGIN PASSWORD '" + runtimePassword + "'",
      );
    }
    await owner.query(`GRANT USAGE ON SCHEMA public TO ante_app;
      GRANT SELECT ON ALL TABLES IN SCHEMA public TO ante_app;
      GRANT INSERT ON pockets,players,ledger,quotes,rounds,requests,dice_deals,andar_offers TO ante_app;
      GRANT UPDATE(balance) ON pockets TO ante_app;
      GRANT UPDATE(refilled_on,limit_day,loss_limit) ON players TO ante_app;
      GRANT UPDATE,DELETE ON quotes,dice_deals,andar_offers TO ante_app;
      GRANT UPDATE(flips,rolled_dice,blackjack_state,andar_bahar_state,stake,gross,version,status,paid,settled_at) ON rounds TO ante_app;
      GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO ante_app`);
  } finally {
    await owner.end();
  }
  const dsn =
    "postgres://ante_app:" +
    runtimePassword +
    "@127.0.0.1:" +
    port +
    "/postgres?sslmode=disable";
  child = spawn(binary, [], {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: dsn },
  });
  process.on("SIGTERM", () => child.kill("SIGTERM"));
  process.on("SIGINT", () => child.kill("SIGTERM"));
  process.exitCode = await new Promise((done, fail) => {
    child.once("error", fail);
    child.once("exit", (code) => done(code ?? 0));
  });
} catch (e) {
  console.error(
    e?.message ||
      "Local PostgreSQL failed to start. Check its port and data directory.",
  );
  process.exitCode = 1;
} finally {
  if (started) await pg.stop();
}
