import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const suite = process.argv[2] || "worker";
assert.ok(
  ["worker", "companion-browser", "past-open-week-browser", "expense-api", "integration-credentials-browser"].includes(suite),
  `Unknown local Worker suite: ${suite}`,
);
const port = Number(process.env.TEST_WORKER_PORT || 8787);
const base = `http://127.0.0.1:${port}`;
const persistPath = path.join("data", "local-d1", `${suite}-${process.pid}`);
const wrangler = path.join(
  root,
  "node_modules",
  "wrangler",
  "bin",
  "wrangler.js",
);
const env = { ...process.env, CI: "1" };

function runWrangler(args) {
  const result = spawnSync(process.execPath, [wrangler, ...args], {
    cwd: root,
    env,
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `Wrangler failed: ${args.join(" ")}`);
}

async function waitForServer(server) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (server.exitCode !== null)
      throw new Error(`Local Worker exited with code ${server.exitCode}`);
    try {
      const response = await fetch(`${base}/api/state`);
      if (response.status === 401) return;
    } catch {
      // The local runtime may need a few seconds to initialize.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Local Worker did not become ready at ${base}`);
}

async function stopServer(server) {
  if (server.exitCode !== null) return;
  const exited = new Promise((resolve) => server.once("exit", resolve));
  server.kill("SIGINT");
  if ((await Promise.race([exited.then(() => true), delay(10000)])) === true)
    return;
  server.kill("SIGTERM");
  if ((await Promise.race([exited.then(() => true), delay(5000)])) === true)
    return;
  server.kill("SIGKILL");
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

rmSync(path.resolve(root, persistPath), { recursive: true, force: true });
runWrangler([
  "d1",
  "migrations",
  "apply",
  "finance-tracker",
  "--local",
  "--persist-to",
  persistPath,
]);

const server = spawn(
  process.execPath,
  [
    wrangler,
    "dev",
    "--local",
    "--persist-to",
    persistPath,
    "--var",
    "REGISTRATION_CODE:local-test-invitation",
    "--ip",
    "127.0.0.1",
    "--port",
    String(port),
    "--log-level",
    "error",
    "--show-interactive-dev-session=false",
  ],
  { cwd: root, env, stdio: "inherit" },
);

try {
  await waitForServer(server);
  const test = {
    worker: "tests/worker.mjs",
    "companion-browser": "tests/companion-browser.cjs",
    "past-open-week-browser": "tests/past-open-week-browser.cjs",
    "expense-api": "tests/api-expenses.mjs",
    "integration-credentials-browser": "tests/integration-credentials-browser.cjs",
  }[suite];
  const result = spawnSync(process.execPath, [test], {
    cwd: root,
    env: { ...env, TEST_WORKER_URL: base },
    stdio: "inherit",
  });
  if (result.error) throw result.error;
  assert.equal(result.status, 0, `${test} failed`);
} finally {
  await stopServer(server);
}
