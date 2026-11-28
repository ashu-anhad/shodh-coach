// Browser test for API mode: the real backend (an in-memory PostgreSQL) behind the real pages.
// Run: npm run e2e:api   (starts its own dev server on port 3100 and stops it afterwards)
import { spawn } from "node:child_process";
import puppeteer from "puppeteer-core";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const server = spawn("npx", ["next", "dev", "-p", String(PORT)], {
  env: { ...process.env, NEXT_PUBLIC_MODE: "api", DATABASE_URL: "pglite://memory", PROVIDER_MODE: "mock", NEXT_DIST_DIR: ".next-api", SESSION_SECRET: "x".repeat(40), CRON_SECRET: "y".repeat(20), APP_URL: BASE },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
let log = "";
server.stdout.on("data", (d) => (log += d));
server.stderr.on("data", (d) => (log += d));
const stop = () => { try { process.kill(-server.pid); } catch { server.kill(); } };
process.on("exit", stop);

for (let i = 0; i < 120 && !log.includes("Ready"); i++) await new Promise((r) => setTimeout(r, 500));
if (!log.includes("Ready")) { console.error("The dev server did not start:\n" + log.slice(-1500)); stop(); process.exit(1); }
await new Promise((r) => setTimeout(r, 4000)); // let the in-memory database finish its migrations

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
let failures = 0;
const ok = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`); if (!cond) failures++; };
const text = (page) => page.evaluate(() => document.body.innerText);
const settle = (ms = 700) => new Promise((r) => setTimeout(r, ms));
const clickText = (page, sel, t) => page.evaluate((s, x) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().startsWith(x))?.click(), sel, t);
async function fresh() {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1280, height: 900 });
  page.on("pageerror", (e) => { console.log("PAGE ERROR:", e.message); failures++; });
  return page;
}
const go = async (page, path) => { await page.goto(BASE + path, { waitUntil: "networkidle0" }); await settle(900); };
const outboxLink = async (page, subject) => {
  await go(page, "/dev/mailbox");
  for (let i = 0; i < 6; i++) { const href = await page.evaluate((s) => { const li = [...document.querySelectorAll("li")].find((x) => x.innerText.includes(s)); return li?.querySelector("a")?.getAttribute("href"); }, subject); if (href) return href; await settle(1500); }
  return null;
};

try {
  let page = await fresh();
  // Sign up
  await go(page, "/signup");
  await page.type("input[autocomplete=name]", "Asha Verma");
  await page.type("input[type=email]", "asha@example.in");
  await page.type("input[type=password]", "a-long-passphrase-42");
  for (const n of ["acceptTerms", "acceptPrivacy", "acceptIntegrity"]) await page.click(`input[name=${n}]`);
  await page.click("button[type=submit]");
  await settle(1800);
  ok("signup: the real backend creates the account", (await text(page)).includes("Check your email to verify your account"));
  const cookies = await page.cookies();
  const session = cookies.find((c) => c.name === "sc_session");
  ok("session: cookie is httpOnly and not readable by page scripts", !!session?.httpOnly && !(await page.evaluate(() => document.cookie)).includes("sc_session"));
  const verify = await outboxLink(page, "Verify your email");
  ok("signup: verification email was sent through the provider", !!verify && verify.startsWith("/verify-email?token="), String(verify));
  await go(page, verify);
  ok("verify: the link verifies the email", (await text(page)).includes("Your email is verified"));
  await go(page, verify);
  ok("verify: the same link cannot be used twice", (await text(page)).includes("isn't valid"));

  // Onboarding saves to the server and survives a reload
  await go(page, "/onboarding");
  if (page.url().includes("/onboarding/consent")) ok("onboarding: consent not needed after email sign-up", false);
  await page.waitForSelector("select", { timeout: 15000 }).catch(() => undefined);
  const selects = await page.$$("select");
  if (selects.length === 0) { console.log("DEBUG onboarding url:", page.url(), (await text(page)).slice(0, 200), await page.evaluate(() => fetch("/api/me").then((r) => r.text())), (await page.cookies()).map((c) => c.name)); throw new Error("onboarding form not found"); }
  await selects[0].select("Management");
  await selects[1].select("year_1");
  await page.type("input[autocomplete=organization]", "Test University");
  await page.type("input[inputmode=numeric]", "9876543210");
  await page.click("button[type=submit]"); await settle(400);
  await page.click("button[type=submit]"); await settle(400);
  await (await page.$$("input[type=checkbox]")).at(-1).click();
  await page.click("button[type=submit]"); await settle(400);
  await page.click("button[type=submit]");
  await settle(2000);
  ok("onboarding: finishing saves the profile and opens My Learning", page.url().endsWith("/dashboard"), page.url());
  await page.reload({ waitUntil: "networkidle0" }); await settle(1500);
  ok("session: still logged in after a reload (from the server cookie)", (await text(page)).includes("Welcome back, Asha"));
  await go(page, "/account");
  ok("account: the saved profile comes back from the server", (await page.$eval("input[autocomplete=name]", (e) => e.value)) === "Asha Verma" && (await page.$eval("input[autocomplete=organization]", (e) => e.value)) === "Test University");

  // Log out, wrong password, lockout, right password
  const forged = await page.evaluate(() => fetch("/api/auth/logout", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).then((r) => r.status)); // no CSRF token on purpose
  const still = await page.evaluate(() => fetch("/api/me").then((r) => r.json()));
  ok("csrf: a logout without the CSRF token is refused and the session stays", forged === 403 && still.user?.email === "asha@example.in", `status ${forged}`);
  await page.evaluate(() => { document.cookie = "sc_session=; Max-Age=0; path=/"; });
  await go(page, "/login");
  let errors = "";
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => { for (const i of document.querySelectorAll("input")) { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ""); i.dispatchEvent(new Event("input", { bubbles: true })); } });
    await page.type("input[type=email]", "asha@example.in");
    await page.type("input[type=password]", "wrong-password-1");
    await page.click("button[type=submit]");
    await settle(1100);
    errors = await text(page);
  }
  ok("login: five wrong passwords lock the account for 15 minutes", errors.includes("Too many failed attempts"));
  await go(page, "/login");
  await page.type("input[type=email]", "asha@example.in");
  await page.type("input[type=password]", "a-long-passphrase-42");
  await page.click("button[type=submit]");
  await settle(1500);
  ok("login: even the right password is refused while locked", (await text(page)).includes("Too many failed attempts"));

  // Password reset unlocks and signs in with the new password
  await go(page, "/forgot-password");
  await page.type("input[type=email]", "asha@example.in");
  await page.click("button[type=submit]");
  await settle(1200);
  const reset = await outboxLink(page, "Reset your ShodhCoach password");
  ok("reset: email with a reset link is sent", !!reset && reset.startsWith("/reset-password?token="));
  await go(page, reset);
  const pw = await page.$$("input[type=password]");
  await pw[0].type("brand-new-passphrase-9");
  await pw[1].type("brand-new-passphrase-9");
  await page.click("button[type=submit]");
  await settle(1500);
  ok("reset: the new password is accepted", (await text(page)).includes("Your password was changed"));
  await go(page, "/login");
  await page.type("input[type=email]", "asha@example.in");
  await page.type("input[type=password]", "brand-new-passphrase-9");
  await page.click("button[type=submit]");
  await settle(2000);
  ok("login: works with the new password and lands on My Learning", page.url().endsWith("/dashboard"), page.url());

  // Mobile OTP
  page = await fresh();
  await go(page, "/login/otp");
  await page.type("input[inputmode=numeric]", "9876543210");
  await page.click("button[type=submit]");
  await settle(1500);
  ok("otp: a code is requested", (await text(page)).includes("6-digit code"));
  await go(page, "/dev/mailbox");
  const sms = await text(page);
  const code = /Your ShodhCoach OTP is (\d{6})/.exec(sms)?.[1];
  ok("otp: the SMS reaches the provider", !!code);
  await go(page, "/login/otp");
  await page.type("input[inputmode=numeric]", "9876543210");
  await page.click("button[type=submit]");
  await settle(1500);
  await go(page, "/dev/mailbox");
  const code2 = [...(await text(page)).matchAll(/OTP is (\d{6})/g)][0][1];
  await go(page, "/login/otp");
  await page.type("input[inputmode=numeric]", "9876543210");
  await page.click("button[type=submit]");
  await settle(1500);
  await page.type("input[autocomplete=one-time-code]", "000000");
  await page.click("button[type=submit]");
  await settle(1200);
  ok("otp: a wrong code is rejected", (await text(page)).includes("incorrect or has expired"));
  void code; void code2;

  // Google (development chooser): a new person goes to consent first
  page = await fresh();
  await go(page, "/login/google");
  await clickText(page, "button", "Neha Kulkarni");
  await settle(2000);
  ok("google: a new account is sent to the consent screen", page.url().endsWith("/onboarding/consent"), page.url());
} finally {
  await browser.close();
  stop();
}
console.log(failures ? `\n${failures} check(s) failed` : "\nAll API-mode checks passed");
process.exit(failures ? 1 : 0);
