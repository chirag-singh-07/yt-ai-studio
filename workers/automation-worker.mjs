import { existsSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const token = process.env.AUTOMATION_WORKER_SECRET?.trim();
if (!token || token.length < 32) {
  console.error("Set AUTOMATION_WORKER_SECRET to a value of at least 32 characters.");
  process.exit(1);
}

const localOrigin = process.env.PORT ? `http://127.0.0.1:${process.env.PORT}` : "http://localhost:3000";
const endpoint = new URL("/api/automation/tick", process.env.AUTOMATION_APP_URL ?? localOrigin);
const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
if (endpoint.protocol !== "https:" && !(endpoint.protocol === "http:" && loopback)) {
  console.error("Use HTTPS or a local loopback URL for AUTOMATION_APP_URL.");
  process.exit(1);
}

const shutdown = new AbortController();
process.once("SIGINT", () => shutdown.abort());
process.once("SIGTERM", () => shutdown.abort());
console.log("Shorts automation worker started.");

let lastProblem;
while (!shutdown.signal.aborted) {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
      signal: AbortSignal.any([shutdown.signal, AbortSignal.timeout(150_000)]),
    });
    if (!response.ok) throw new Error(`Scheduler returned HTTP ${response.status}.`);
    await response.body?.cancel();
    if (lastProblem) console.log("Scheduler connection recovered.");
    lastProblem = undefined;
  } catch (error) {
    if (shutdown.signal.aborted) break;
    const problem = error.message;
    if (problem !== lastProblem) console.error(problem);
    lastProblem = problem;
  }
  await sleep(15_000, undefined, { signal: shutdown.signal }).catch(() => {});
}
