import { readFile } from "node:fs/promises";
import pg from "pg";

const database =
  process.env.DATABASE_MIGRATION_URL ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_URL;
if (!database) {
  console.log(
    "Wallet storage is not connected. Set DATABASE_URL on this project and redeploy to enable the API.",
  );
} else {
  const client = new pg.Client({
    connectionString: database,
    connectionTimeoutMillis: 10000,
  });
  try {
    await client.connect();
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(175238, 1)");
    await client.query(
      await readFile(new URL("../schema.sql", import.meta.url), "utf8"),
    );
    await client.query("COMMIT");
    console.log("Wallet schema ready.");
  } catch (error) {
    console.error(
      "Wallet migration failed. Check the database connection and schema permissions.",
      error.code || "",
    );
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}
