// Load test (B7, NFR-02 and NFR-04): virtual users browse the public site and the learner area with think time, then
// p50/p95/p99 per endpoint are printed. Needs a running server in API mode with the sample data (demo accounts).
//   node scripts/load-test.mjs --url http://localhost:3100 --users 100 --duration 60
// --learner-prefix loadtest logs learner n in as loadtest{n}@example.in (accounts made beforehand, see docs/runbooks/load-test.md);
// without it the three demo learners are shared, and the concurrent-session limit signs older sessions out (401s).
// Each virtual user sends its own x-forwarded-for so per-network rate limits do not skew the result; only do that
// against a local or staging server you control (on Vercel the header is set by the platform and cannot be chosen).
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1]]] : acc), []));
const BASE = (args.url ?? "http://localhost:3000").replace(/\/$/, "");
const USERS = Number(args.users ?? 50);
const DURATION_S = Number(args.duration ?? 30);
const THINK_MS = [Number(args["think-min"] ?? 500), Number(args["think-max"] ?? 2000)];
const LEARNERS = ["priya@demo.shodhcoach.in", "rajesh@demo.shodhcoach.in", "divya@demo.shodhcoach.in"];
const PASSWORD = args.password ?? "Demo@12345";
const SEARCHES = ["thesis", "literature review", "spss", "research proposal", "viva", "zotero"];

const stats = new Map();
function record(name, ms, status) {
  const s = stats.get(name) ?? { times: [], statuses: {} };
  s.times.push(ms);
  s.statuses[status] = (s.statuses[status] ?? 0) + 1;
  stats.set(name, s);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const think = () => sleep(THINK_MS[0] + Math.random() * (THINK_MS[1] - THINK_MS[0]));
const pick = (list) => list[Math.floor(Math.random() * list.length)];

async function call(name, path, { ip, cookie, method = "GET", body, csrf } = {}) {
  const headers = { "x-forwarded-for": ip, accept: "application/json" };
  if (cookie) headers.cookie = cookie;
  if (csrf) headers["x-csrf-token"] = csrf;
  if (body) { headers["content-type"] = "application/json"; headers.origin = BASE; }
  const started = performance.now();
  let status = 0;
  let res;
  try {
    res = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30_000) });
    status = res.status;
    await res.arrayBuffer();
  } catch {
    status = "error";
  }
  record(name, performance.now() - started, status);
  return res;
}

async function visitor(n, until) {
  const ip = `10.${(n >> 8) & 255}.${n & 255}.1`;
  await call("GET /api/public", "/api/public", { ip });
  while (Date.now() < until) {
    const r = Math.random();
    if (r < 0.4) await call("GET /api/public", "/api/public", { ip });
    else if (r < 0.7) await call("GET /api/search", `/api/search?q=${encodeURIComponent(pick(SEARCHES))}`, { ip });
    else if (r < 0.85) await call("GET / (home page)", "/", { ip });
    else await call("GET /api/health", "/api/health", { ip });
    await think();
  }
}

async function learner(n, until) {
  const ip = `10.${(n >> 8) & 255}.${n & 255}.2`;
  const email = args["learner-prefix"] ? `${args["learner-prefix"]}${n + 1}@example.in` : LEARNERS[n % LEARNERS.length];
  const res = await call("POST /api/auth/login", "/api/auth/login", { ip, method: "POST", body: { email, password: PASSWORD } });
  if (!res || res.status !== 200) return visitor(n, until);
  const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0];
  while (Date.now() < until) {
    const r = Math.random();
    if (r < 0.35) await call("GET /api/me/learning", "/api/me/learning", { ip, cookie });
    else if (r < 0.55) await call("GET /api/me", "/api/me", { ip, cookie });
    else if (r < 0.75) await call("GET /api/me/support", "/api/me/support", { ip, cookie });
    else if (r < 0.9) await call("GET /api/me/commerce", "/api/me/commerce", { ip, cookie });
    else await call("GET /api/public", "/api/public", { ip });
    await think();
  }
}

const pct = (sorted, p) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

console.log(`Load test: ${USERS} users (40% logged-in learners) for ${DURATION_S}s against ${BASE}, think time ${THINK_MS[0]}-${THINK_MS[1]} ms`);
const until = Date.now() + DURATION_S * 1000;
const started = Date.now();
// Users arrive over the first fifth of the run rather than all in the same millisecond.
await Promise.all(Array.from({ length: USERS }, async (_, i) => {
  await sleep((i / USERS) * DURATION_S * 200);
  return i % 5 < 2 ? learner(i, until) : visitor(i, until);
}));
const elapsed = (Date.now() - started) / 1000;

let total = 0;
let failed = 0;
const all = [];
const rows = [...stats.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, s]) => {
  const sorted = [...s.times].sort((a, b) => a - b);
  all.push(...sorted);
  total += sorted.length;
  const bad = Object.entries(s.statuses).filter(([code]) => code === "error" || Number(code) >= 500).reduce((n, [, c]) => n + c, 0);
  failed += bad;
  return { endpoint: name, requests: sorted.length, p50: Math.round(pct(sorted, 50)), p95: Math.round(pct(sorted, 95)), p99: Math.round(pct(sorted, 99)), max: Math.round(sorted.at(-1)), statuses: JSON.stringify(s.statuses) };
});
console.table(rows);
all.sort((a, b) => a - b);
const p95 = Math.round(pct(all, 95));
console.log(`${total} requests in ${elapsed.toFixed(0)}s (${(total / elapsed).toFixed(1)}/s). Overall p95 ${p95} ms. Errors and 5xx: ${failed}.`);
console.log(p95 < 500 && failed === 0 ? "PASS: p95 under 500 ms with no errors (NFR-02)." : "FAIL: p95 at or over 500 ms, or errors seen.");
process.exitCode = p95 < 500 && failed === 0 ? 0 : 1;
