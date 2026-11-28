// Browser audit (B7): opens the main pages as a visitor, a learner and an admin, and reports
//  - content security policy violations (anything the CSP blocked), and
//  - accessibility problems found by axe-core against WCAG 2.1 A and AA (serious and critical ones fail the run).
// Run against a server in API mode with the sample data:  BASE=http://localhost:3100 npm run e2e:audit
// Works in demo mode too (the login form is the same); needs Chrome (CHROME_PATH to override).
import puppeteer from "puppeteer-core";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const AXE = require.resolve("axe-core/axe.min.js");
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = (process.env.BASE ?? "http://localhost:3000").replace(/\/$/, "");
const PASSWORD = process.env.DEMO_PASSWORD ?? "Demo@12345";

const PAGES = {
  visitor: ["/", "/courses", "/courses/starting-your-phd-right", "/pricing", "/live", "/mentors", "/about", "/contact", "/faq", "/help", "/login", "/signup", "/verify"],
  learner: ["/dashboard", "/my-roadmap", "/certificates", "/account", "/orders", "/sessions", "/mentoring", "/doubts", "/tickets", "/notifications"],
  admin: ["/admin", "/admin/users", "/admin/orders", "/admin/reports", "/admin/support", "/admin/audit-log"],
};
const ACCOUNTS = { learner: "priya@demo.shodhcoach.in", admin: "admin@demo.shodhcoach.in" };

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
let failures = 0;
const summary = [];

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.type("input[type=email]", email);
  await page.type("input[type=password]", PASSWORD);
  await Promise.all([page.waitForNavigation({ waitUntil: "networkidle0" }).catch(() => {}), page.click("form button[type=submit]")]);
  await new Promise((r) => setTimeout(r, 800));
}

async function audit(role) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  // Collected in the page and read after each visit; every blocked load or inline script shows up here.
  await page.evaluateOnNewDocument(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} blocked ${e.blockedURI || "inline"}`));
  });
  page.on("pageerror", (e) => { console.log(`  PAGE ERROR (${role}): ${e.message.slice(0, 200)}`); failures++; });
  // Nobody clicks the cookie banner during an audit; it is checked on the first page as it is.
  if (ACCOUNTS[role]) await login(page, ACCOUNTS[role]);
  for (const path of PAGES[role]) {
    try {
      await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0", timeout: 30_000 });
    } catch (e) {
      console.log(`FAIL  ${role.padEnd(7)} ${path}  did not finish loading: ${e.message}`);
      failures++;
      continue;
    }
    await new Promise((r) => setTimeout(r, 500));
    const landed = new URL(page.url()).pathname;
    const csp = await page.evaluate(() => window.__csp ?? []);
    await page.addScriptTag({ path: AXE });
    const result = await page.evaluate(async () => {
      const r = await window.axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] } });
      return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, target: v.nodes[0]?.target?.join(" ") }));
    });
    const serious = result.filter((v) => v.impact === "serious" || v.impact === "critical");
    const bad = csp.length > 0 || serious.length > 0 || landed !== path;
    if (bad) failures++;
    console.log(`${bad ? "FAIL" : "PASS"}  ${role.padEnd(7)} ${path}${landed !== path ? ` (ended on ${landed})` : ""}  csp:${csp.length} a11y:${result.length} (${serious.length} serious)`);
    for (const c of csp) console.log(`        CSP ${c}`);
    for (const v of result) console.log(`        ${v.impact.padEnd(8)} ${v.id}: ${v.help} [${v.nodes}x, e.g. ${v.target}]`);
    summary.push({ role, path, csp: csp.length, a11y: result.length, serious: serious.length });
  }
  await ctx.close();
}

for (const role of Object.keys(PAGES)) await audit(role);
await browser.close();
console.log(`\n${summary.length} pages audited. ${failures === 0 ? "All clean." : `${failures} problem(s).`}`);
process.exitCode = failures ? 1 : 0;
