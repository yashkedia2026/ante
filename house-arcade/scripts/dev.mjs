import { readFile } from "node:fs/promises";
import { build } from "vite";

const origin = process.env.ANTE_ORIGIN || "http://127.0.0.1:4317";
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) {
  throw new Error("ANTE_ORIGIN must be a loopback HTTP URL with a port.");
}

// Reuse this checkout's running table so a second launch doesn't reopen its database.
async function tableIsRunning() {
  const options = { redirect: "error", signal: AbortSignal.timeout(2000) };
  let index;
  try {
    index = await fetch(origin, options);
  } catch (error) {
    if (error.cause?.code === "ECONNREFUSED") return false;
    throw error;
  }
  const state = await fetch(origin + "/api/state", options);
  if (
    index.ok &&
    state.status === 401 &&
    (await index.text()) === (await readFile("dist/index.html", "utf8"))
  ) return true;
  throw new Error(`Another service is using ${origin}. Check the port before starting Ante.`);
}

const watcher = await build({
  root: "web",
  build: { outDir: "../dist", emptyOutDir: false, watch: {} },
});
try {
  await new Promise((resolve, reject) => {
    const firstBuild = (event) => {
      if (event.code === "ERROR" || event.code === "END") {
        watcher.off("event", firstBuild);
        if (event.code === "ERROR") reject(event.error);
        else resolve();
      }
    };
    watcher.on("event", firstBuild);
  });
  console.log("Watching frontend changes. Refresh your browser after a rebuild.");
  if (await tableIsRunning()) {
    console.log(`Ante is already running at ${origin}`);
  } else {
    await import("./start.mjs");
    await watcher.close();
  }
} catch (error) {
  await watcher.close();
  throw error;
}
