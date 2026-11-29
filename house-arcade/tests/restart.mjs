import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import net from "node:net";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
async function port() {
  const socket = net.createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const value = socket.address().port;
  await new Promise((done) => socket.close(done));
  return value;
}
const dir = await mkdtemp(join(tmpdir(), "ante-restart-"));
const origin = "http://127.0.0.1:" + (await port());
const dbPort = String(await port());
let proc, exitPromise, cookie;
async function start() {
  const launcher = process.argv.includes("--dev") ? "scripts/dev.mjs" : "scripts/start.mjs";
  proc = spawn(process.execPath, [launcher], {
    env: {
      ...process.env,
      ANTE_ORIGIN: origin,
      ANTE_DATA_DIR: dir,
      ANTE_DB_PORT: dbPort,
    },
    stdio: ["ignore", "ignore", "inherit"],
  });
  exitPromise = once(proc, "exit");
  for (let n = 0; n < 900; n++) {
    if (proc.exitCode !== null) throw Error("Test service exited");
    try {
      if ((await fetch(origin)).ok) return;
    } catch {}
    await delay(100);
  }
  throw Error("Test service startup timed out");
}
async function stop() {
  if (!proc) return;
  if (proc.exitCode === null) proc.kill("SIGTERM");
  await exitPromise;
  proc = null;
}
async function api(path, body) {
  const r = await fetch(origin + "/api/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: origin,
      Cookie: cookie || "",
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert(r.ok, "Request failed: " + r.status);
  if (r.headers.has("set-cookie"))
    cookie = r.headers.get("set-cookie").split(";")[0];
  return r.json();
}
try {
  await start();
  await api("session", {});
  const q = await api("quote", { stake: 10, pattern: "HTH" });
  const opened = await api("action", { kind: "place", quote: q.id });
  await stop();
  await start();
  const recovered = await api("state");
  assert.equal(recovered.active.id, opened.active.id);
  assert.equal(recovered.balance, 99000);
  assert.equal(recovered.entries.filter((e) => e.reason === "stake").length, 1);
  await api("action", { kind: "flip", round: recovered.active.id, version: 0 });
  console.log(
    "A full database and service restart preserved the guest, stake, reserve, and playable round.",
  );
} finally {
  await stop();
  await rm(dir, { recursive: true, force: true });
}
