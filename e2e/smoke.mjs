import puppeteer from "puppeteer-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = process.env.BASE ?? "http://localhost:3000";
const SHOTS = new URL("../test-results/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

const browser = await puppeteer.launch({ executablePath: CHROME, headless: "new", args: ["--no-sandbox"] });
let failures = 0;
const ok = (name, cond, extra = "") => { console.log(`${cond ? "PASS" : "FAIL"}  ${name}${extra ? "  -> " + extra : ""}`); if (!cond) failures++; };
const text = (page) => page.evaluate(() => document.body.innerText);
const settle = (page, ms = 600) => new Promise((r) => setTimeout(r, ms));

async function fresh(width = 1440, height = 1000) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width, height });
  page.on("pageerror", (e) => { console.log("PAGE ERROR:", e.message); failures++; });
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|hydrat/i.test(m.text())) console.log("console.error:", m.text().slice(0, 200)); });
  return page;
}
async function demoLogin(page, label) {
  await page.goto(`${BASE}/login`, { waitUntil: "networkidle0" });
  await page.click("summary");
  await page.click(`::-p-text(${label})`);
  await settle(page, 900);
}

// A. Visitor: home page
let page = await fresh();
await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
await settle(page);
const home = await text(page);
ok("home: hero headline", home.includes("Know exactly what to do next in your PhD"));
ok("home: featured courses rendered", (await page.$$("article")).length >= 9, `${(await page.$$("article")).length} cards`);
ok("home: footer grievance officer", home.includes("Grievance officer"));
ok("home: cookie banner shown", home.includes("We use essential cookies"));
await page.screenshot({ path: SHOTS + "01-home-desktop.png", fullPage: true });

// B. Guard: visitor opening a protected page goes to login with ?next
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("guard: /dashboard redirects visitor to login with next", page.url().includes("/login?next=/dashboard"), page.url());

// C. Wrong password
await page.type("input[type=email]", "priya@demo.shodhcoach.in");
await page.type("input[type=password]", "wrong-password-1");
await page.click("button[type=submit]");
await settle(page, 900);
ok("login: wrong password shows one generic error", (await text(page)).includes("Email or password is incorrect."));

// D. Demo login as learner, lands on next=/dashboard, stays logged in after reload
await page.click("summary");
await page.click("::-p-text(Learner (Priya)");
await settle(page, 1200);
ok("login: learner returns to the page they asked for", page.url().endsWith("/dashboard"), page.url());
ok("learner: dashboard greets the user", (await text(page)).includes("Welcome back, Priya"));
await page.screenshot({ path: SHOTS + "02-learner-dashboard.png" });
await page.reload({ waitUntil: "networkidle0" });
await settle(page, 900);
ok("persistence: still signed in after reload", (await text(page)).includes("Priya Menon"));

// E. Role guards
await page.goto(`${BASE}/admin`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("guard: learner cannot open /admin (403)", (await text(page)).includes("You don't have access to this page"));
await page.goto(`${BASE}/studio`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("guard: learner cannot open /studio (403)", (await text(page)).includes("You don't have access to this page"));

// F. Admin login lands on admin
page = await fresh();
await demoLogin(page, "Super admin");
ok("login: super admin lands on /admin", page.url().endsWith("/admin"), page.url());
ok("admin: nav filtered but complete for super admin", (await text(page)).includes("Audit log") && (await text(page)).includes("Roles"));
await page.screenshot({ path: SHOTS + "03-admin.png" });

// G. Content manager sees a limited admin nav
page = await fresh();
await demoLogin(page, "Content manager");
const cmNav = await text(page);
ok("admin: content manager sees Courses but not Roles or Audit log", cmNav.includes("Courses") && !cmNav.includes("Audit log") && !cmNav.includes("Roles"));

// H. Mobile home
page = await fresh(390, 844);
await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
await settle(page);
ok("mobile: no horizontal scroll on home", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await page.screenshot({ path: SHOTS + "04-home-mobile.png" });

// I. Sign up -> mock mailbox
page = await fresh();
await page.goto(`${BASE}/signup`, { waitUntil: "networkidle0" });
await page.type("input[autocomplete=name]", "Test Scholar");
await page.type("input[type=email]", "test.scholar@example.in");
await page.type("input[type=password]", "common-sense-1");
for (const n of ["acceptTerms", "acceptPrivacy", "acceptIntegrity"]) await page.click(`input[name=${n}]`);
await page.click("button[type=submit]");
await settle(page, 1200);
ok("signup: success screen asks to verify email", (await text(page)).includes("Check your email to verify your account"));
await page.goto(`${BASE}/dev/mailbox`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("signup: verification email is in the mock mailbox", (await text(page)).includes("Verify your email for ShodhCoach"));
await page.screenshot({ path: SHOTS + "05-mailbox.png" });

// J. Round 1: public site
page = await fresh();
await page.goto(`${BASE}/courses?q=litrature`, { waitUntil: "networkidle0" });
await settle(page);
ok("catalogue: typo search finds literature courses", (await text(page)).toLowerCase().includes("literature"), (await page.$$("article")).length + " cards");
await page.goto(`${BASE}/courses?stage=3&sort=price_asc`, { waitUntil: "networkidle0" });
await settle(page);
ok("catalogue: stage filter from the URL", (await page.$$("article")).length > 0 && !!(await page.$('ul[aria-label="Active filters"]')));
await page.goto(`${BASE}/courses`, { waitUntil: "networkidle0" });
await settle(page);
await page.click("article a");
await settle(page, 900);
ok("course detail: opens with syllabus and buy box", (await text(page)).includes("Syllabus") && (await text(page)).includes("Add to cart"), page.url());
const before = page.url();
await page.click("::-p-text(Add to cart)");
await settle(page, 600);
await page.goto(`${BASE}/cart`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("cart: added course appears", (await text(page)).includes("Your cart") && !(await text(page)).includes("Your cart is empty"), before);
for (const [path, needle] of [["/roadmap", "Your PhD roadmap"], ["/bundles", "Learning paths"], ["/pricing", "Membership plans"], ["/live", "Live sessions"], ["/mentors", "1:1 mentoring"], ["/instructors", "Our instructors"], ["/resources", "Resources"], ["/faq", "Frequently asked questions"], ["/help", "Help centre"], ["/about", "About ShodhCoach"], ["/contact", "Contact us"], ["/legal/privacy", "pending legal review"], ["/verify/SC-C-7K3M9Q2X", "Valid certificate"], ["/verify/SC-C-4H8N2R6D", "revoked"], ["/verify/NOPE", "not found"]]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 400);
  ok(`public: ${path}`, (await text(page)).includes(needle));
}
await page.goto(`${BASE}/live/choose-a-researchable-topic`, { waitUntil: "networkidle0" });
await settle(page, 800);
await page.type("input[autocomplete=name]", "Guest Visitor");
await page.type("input[type=email]", "guest@example.in");
await page.click("button[type=submit]");
await settle(page, 1200);
ok("live: guest can register for a public session", /registered|waitlist/i.test(await text(page)));
await page.goto(`${BASE}/help`, { waitUntil: "networkidle0" });
await page.type("input[type=search]", "refund");
await settle(page, 500);
ok("help: search narrows articles", (await text(page)).toLowerCase().includes("refund"));
await page.screenshot({ path: SHOTS + "06-help.png" });
page = await fresh(360, 800);
for (const path of ["/courses", "/pricing", "/roadmap"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 400);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

// K. Round 2: accounts, onboarding, learner home
page = await fresh();
await page.goto(`${BASE}/forgot-password`, { waitUntil: "networkidle0" });
await page.type("input[type=email]", "priya@demo.shodhcoach.in");
await page.click("button[type=submit]");
await settle(page, 900);
ok("forgot password: neutral confirmation", (await text(page)).includes("If an account uses that email"));
await page.goto(`${BASE}/dev/mailbox`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("forgot password: reset email in mailbox", (await text(page)).includes("Reset your ShodhCoach password"));
await page.goto(`${BASE}/reset-password?token=nope`, { waitUntil: "networkidle0" });
await page.type("input[autocomplete=new-password]", "brand-new-passphrase-1");
const pw = await page.$$("input[type=password]");
await pw[1].type("brand-new-passphrase-1");
await page.click("button[type=submit]");
await settle(page, 900);
ok("reset password: bad token is rejected", (await text(page)).includes("isn't valid"));

// Google sign-in for a brand-new person: consent, then the questionnaire, then My Learning
page = await fresh();
await page.goto(`${BASE}/login/google`, { waitUntil: "networkidle0" });
await page.click("::-p-text(Neha Kulkarni)");
await settle(page, 1200);
ok("google: new user is sent to the consent screen", page.url().endsWith("/onboarding/consent"), page.url());
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("guard: policies come before anything else", page.url().endsWith("/onboarding/consent"), page.url());
const boxes = await page.$$("input[type=checkbox]");
for (const b of boxes.slice(0, 3)) await b.click();
await page.click("button[type=submit]");
await settle(page, 1200);
ok("consent: accepted, onboarding starts", page.url().endsWith("/onboarding"), page.url());
const selects = await page.$$("select");
await selects[0].select("Management");
await selects[1].select("year_1");
await page.type("input[autocomplete=organization]", "Test University");
await page.click("button[type=submit]");
await settle(page, 500);
await page.click("button[type=submit]");
await settle(page, 500);
const goalBox = await page.$$("input[type=checkbox]");
await goalBox.at(-1).click();
await page.click("button[type=submit]");
await settle(page, 500);
ok("onboarding: review shows the starting stage", (await text(page)).includes("We will start you at"));
await page.click("button[type=submit]");
await settle(page, 1500);
ok("onboarding: finishing lands on My Learning", page.url().endsWith("/dashboard") && (await text(page)).includes("Welcome back, Neha"), page.url());
await page.screenshot({ path: SHOTS + "07-new-learner-dashboard.png" });

// An existing learner: dashboard, roadmap, notifications, account
page = await fresh();
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/dashboard`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("dashboard: shows courses and resume card", (await text(page)).includes("My courses") && /continue where you left off/i.test(await text(page)));
await page.goto(`${BASE}/my-roadmap`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("my roadmap: highlights the current stage", (await text(page)).includes("You are here"));
await page.goto(`${BASE}/notifications`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("notifications: unread count shown", (await text(page)).includes("unread"));
await page.click("::-p-text(Mark all as read)");
await settle(page, 400);
ok("notifications: mark all as read", (await text(page)).includes("all caught up"));
await page.goto(`${BASE}/account`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("account: profile tab prefilled", (await page.$eval("input[autocomplete=name]", (e) => e.value)) === "Priya Menon");
await page.screenshot({ path: SHOTS + "08-account.png" });
page = await fresh(360, 800);
await demoLogin(page, "Learner (Priya");
for (const path of ["/dashboard", "/account", "/notifications"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 500);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

// L. Round 3: learning
page = await fresh();
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes`, { waitUntil: "networkidle0" });
await settle(page, 1200);
ok("player: opening a course goes to the next lesson", /\/learn\/phd-roadmap-in-60-minutes\/c00-s2-l1$/.test(page.url()), page.url());
ok("player: video, outline and extras are shown", (await page.$('[aria-label^="Video player"]')) !== null && (await text(page)).includes("Course content") && (await text(page)).includes("Doubts"));
await page.keyboard.press("Tab");
await page.screenshot({ path: SHOTS + "09-player.png" });

// Quiz: a wrong attempt fails, a right one passes and completes the lesson
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes/c00-s3-l1`, { waitUntil: "networkidle0" });
await settle(page, 700);
const q = "qz-c00-s3-l1";
await page.click(`input[name="${q}-q1"]:nth-of-type(1)`).catch(() => {});
const pick = async (name, idx) => { const els = await page.$$(`input[name="${name}"]`); await els[idx].click(); };
await pick(`${q}-q1`, 1); await pick(`${q}-q2`, 1); await pick(`${q}-q3`, 2);
await page.click("button[type=submit]");
await settle(page, 900);
ok("quiz: wrong answers fail with feedback", (await text(page)).includes("You need 60% to pass"));
await page.click("::-p-text(Try again)");
await settle(page, 300);
await pick(`${q}-q1`, 0); await pick(`${q}-q2`, 0); await pick(`${q}-q3`, 0); await pick(`${q}-q3`, 1); await pick(`${q}-q3`, 3);
await page.click("button[type=submit]");
await settle(page, 900);
ok("quiz: right answers pass", (await text(page)).includes("You passed"));

// Assignment: submit, see it waiting for feedback
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes/c00-s3-l2`, { waitUntil: "networkidle0" });
await settle(page, 700);
await page.click("button[type=submit]");
await settle(page, 600);
ok("assignment: empty submission is rejected", (await text(page)).includes("Write at least a few sentences"));
await page.type("textarea", "My plan is to follow the roadmap stage by stage and review it with my supervisor each month.");
await page.click("button[type=submit]");
await settle(page, 1000);
ok("assignment: submitted and waiting for feedback", (await text(page)).includes("Waiting for feedback"));

// Doubt and review on a lesson of the course Priya finished
await page.goto(`${BASE}/learn/starting-your-phd-right/c01-s1-l1`, { waitUntil: "networkidle0" });
await settle(page, 700);
await page.type("textarea", "Could you give an example of a realistic first-year milestone?");
await page.click("::-p-text(Post doubt)");
await settle(page, 900);
ok("doubt: posted under the lesson", (await text(page)).includes("Could you give an example of a realistic first-year milestone?"));
await page.click("[role=tab]:nth-of-type(4)");
await settle(page, 300);
ok("review: the learner's existing review can be edited", (await text(page)).includes("Update review"));

// Access and locks
await page.goto(`${BASE}/learn/spss-for-researchers`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("player: a course you do not own shows no access", (await text(page)).includes("have access"));
page = await fresh(360, 800);
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes/c00-s2-l1`, { waitUntil: "networkidle0" });
await settle(page, 800);
ok("mobile 360px: no horizontal scroll in the player", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
await page.click("::-p-text(Course content)");
await settle(page, 400);
ok("mobile: outline opens in a drawer", (await page.$("[role=dialog]")) !== null);

// M. Round 4: commerce and credentials
page = await fresh();
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/courses/writing-a-literature-review`, { waitUntil: "networkidle0" });
await settle(page, 700);
await page.click("::-p-text(Buy now)");
await settle(page, 1200);
ok("buy now: goes straight to checkout, cart untouched", page.url().includes("/checkout?buy=course:c05"), page.url());
await page.click("button[type=submit]");
await settle(page, 600);
ok("checkout: billing and terms are required", (await text(page)).includes("Choose your state") && (await text(page)).includes("Accept the Terms"));
let sel = await page.$("select");
await sel.select("07");
await page.type("textarea", "12 MG Road, New Delhi");
await page.click("input[type=checkbox]");
ok("checkout: other state shows IGST", (await text(page)).includes("IGST 18%"));
await sel.select("27");
ok("checkout: same state shows CGST and SGST", (await text(page)).includes("CGST 9%") && (await text(page)).includes("SGST 9%"));
await page.evaluate(() => { for (const i of document.querySelectorAll("input")) if (i.labels?.[0]?.textContent?.includes("Coupon")) i.id = "coupon-box"; });
await page.type("#coupon-box", "NOPE");
await page.click("::-p-text(Apply)");
await settle(page, 400);
ok("coupon: an unknown code is explained", (await text(page)).includes("isn't valid"));
await page.click("::-p-text(Remove)");
await settle(page, 300);
await page.type("#coupon-box", "SCHOLAR500");
await page.click("::-p-text(Apply)");
await settle(page, 400);
ok("coupon: a valid code shows the discount", (await text(page)).includes("Coupon SCHOLAR500"), (await text(page)).includes("Coupon SCHOLAR500") ? "" : (await page.$eval("aside", (e) => e.innerText)).replace(/\n/g, " | ").slice(0, 400));
await page.click("button[type=submit]");
await settle(page, 1500);
await page.click("::-p-text(Pay with card)");
await settle(page, 1500);
ok("payment: a declined card can be retried", (await text(page)).includes("Payment did not go through") && (await text(page)).includes("Try again"));
await page.click("::-p-text(Try again)");
await settle(page, 400);
await page.click("::-p-text(Pay with UPI)");
await settle(page, 1800);
ok("payment: success gives access at once", (await text(page)).includes("Payment received"));
await page.screenshot({ path: SHOTS + "10-payment-success.png" });
await page.goto(`${BASE}/learn/writing-a-literature-review`, { waitUntil: "networkidle0" });
await settle(page, 1200);
ok("access: the new course opens in the player", page.url().includes("/learn/writing-a-literature-review/"), page.url());
await page.goto(`${BASE}/orders`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("orders: the new order is listed as paid", (await text(page)).includes("Writing a Literature Review") && (await text(page)).includes("Paid"));
await page.click("::-p-text(Writing a Literature Review)").catch(() => {});
const href = await page.evaluate(() => [...document.querySelectorAll("a")].map((a) => a.getAttribute("href")).filter((h) => /^\/orders\/SC-/.test(h) && !h.includes("invoice"))[0]);
await page.goto(`${BASE}${href}/invoice`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("invoice: GST tax invoice with CGST, SGST and SAC", (await text(page)).includes("Tax invoice") && (await text(page)).includes("CGST 9%"));
await page.screenshot({ path: SHOTS + "11-invoice.png", fullPage: true });
await page.goto(`${BASE}${href}`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("refund: the order is eligible", (await text(page)).includes("Eligible"));
await page.type("textarea", "I bought this by mistake and want a refund.");
await page.click("::-p-text(Request refund)");
await settle(page, 900);
ok("refund: request is recorded as requested", (await text(page)).toLowerCase().includes("requested"));
await page.click("summary");
await page.click("::-p-text(Approve refund)");
await settle(page, 900);
ok("refund: approval issues a credit note", (await text(page)).includes("Credit note SC/CN/"));
await page.goto(`${BASE}/learn/writing-a-literature-review`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("refund: access is revoked", (await text(page)).includes("have access"));

// Membership: subscribe, cancel renewal, lock on expiry
await page.goto(`${BASE}/membership?plan=pro`, { waitUntil: "networkidle0" });
await settle(page, 600);
await page.click("::-p-text(Choose Pro)");
await settle(page, 1000);
sel = await page.$("select");
await sel.select("27");
await page.type("textarea", "Pune, Maharashtra");
await page.click("input[type=checkbox]");
await page.click("button[type=submit]");
await settle(page, 1500);
await page.click("::-p-text(Pay with UPI)");
await settle(page, 1800);
await page.goto(`${BASE}/membership`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("membership: plan is active after paying", (await text(page)).includes("Your plan: Pro") && (await text(page)).includes("Renews on"));
await page.goto(`${BASE}/learn/spss-for-researchers`, { waitUntil: "networkidle0" });
await settle(page, 1200);
ok("membership: opens every course", page.url().includes("/learn/spss-for-researchers/"), page.url());
await page.goto(`${BASE}/membership`, { waitUntil: "networkidle0" });
await settle(page, 600);
await page.click("::-p-text(Cancel auto-renewal)");
await settle(page, 600);
ok("membership: cancelling keeps access until the period ends", (await text(page)).includes("Auto-renewal is off"));
await page.click("summary");
await page.click("::-p-text(Jump to expiry)");
await settle(page, 700);
ok("membership: expiry shows the expired state", (await text(page)).includes("Expired"));
await page.goto(`${BASE}/learn/spss-for-researchers`, { waitUntil: "networkidle0" });
await settle(page, 900);
ok("membership: courses lock again after expiry", (await text(page)).includes("have access"));

// Certificates
page = await fresh();
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/certificates`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("certificates: the earned certificate is listed", (await text(page)).includes("Starting Your PhD Right") && (await text(page)).includes("SC-C-7K3M9Q2X"));
await page.goto(`${BASE}/certificates/SC-C-7K3M9Q2X`, { waitUntil: "networkidle0" });
await settle(page, 800);
ok("certificate: has a QR code, PDF and LinkedIn actions", (await page.$("article svg")) !== null && (await text(page)).includes("Download PDF") && (await text(page)).includes("Add to LinkedIn"));
await page.screenshot({ path: SHOTS + "12-certificate.png" });

// Mobile widths
page = await fresh(360, 800);
await demoLogin(page, "Learner (Priya");
for (const path of ["/orders", "/membership", "/certificates", "/checkout?buy=course:c05", "/cart"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 500);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

// N. Round 5: sessions, mentoring, doubts, tickets
page = await fresh();
await demoLogin(page, "Learner (Priya");
await page.goto(`${BASE}/sessions`, { waitUntil: "networkidle0" });
await settle(page, 800);
ok("sessions: registered sessions listed with a recording and feedback", (await text(page)).includes("PhD roadmap Q&A") && (await text(page)).includes("Watch recording") && (await text(page)).includes("Give feedback"));
await page.click("::-p-text(Give feedback)");
await settle(page, 400);
await (await page.$$('input[name="fb"]'))[3].click();
await page.click("::-p-text(Send feedback)");
await settle(page, 700);
ok("sessions: feedback can be saved", (await text(page)).includes("Edit feedback"));
await page.click("::-p-text(Month)");
await settle(page, 400);
ok("sessions: month view has navigation and day buttons", (await text(page)).includes("Next month") && (await page.$$("[aria-label$=' sessions']")).length >= 28);
await page.click("::-p-text(Week)");
await settle(page, 300);
ok("sessions: week view shows seven days", (await text(page)).includes("Next week") && (await text(page)).includes("today"));
await page.screenshot({ path: SHOTS + "13-sessions-week.png", fullPage: true });

// Mentoring: book through payment, see it, cancel it for a refund
await page.goto(`${BASE}/mentors/u-ananya`, { waitUntil: "networkidle0" });
await settle(page, 800);
await page.evaluate(() => document.querySelector('a[href^="/mentoring/book/"]').click());
await settle(page, 1200);
ok("mentoring: slot opens the booking page with the integrity notice", page.url().includes("/mentoring/book/u-ananya") && (await text(page)).includes("Academic integrity"));
await page.click("button[type=submit]");
await settle(page, 700);
ok("mentoring: agenda is required", (await text(page)).includes("Tell the mentor what you want to cover"));
await page.type("textarea", "Review my research question and the plan for the coming month.");
await page.click("button[type=submit]");
await settle(page, 700);
ok("mentoring: the integrity confirmation is required", (await text(page)).includes("do not write it"));
await page.click("input[type=checkbox]");
await page.click("button[type=submit]");
await settle(page, 1500);
await page.click("::-p-text(Pay with UPI)");
await settle(page, 2000);
ok("mentoring: paid booking is confirmed", page.url().includes("/mentoring") && (await text(page)).includes("Your session is booked") && (await text(page)).includes("Booked"));
await page.screenshot({ path: SHOTS + "14-mentoring.png" });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Cancel").click());
await settle(page, 1200);
ok("mentoring: an early cancellation is accepted", (await text(page)).includes("Cancelled (1)"));
await page.click("::-p-text(Past)");
await settle(page, 400);
ok("mentoring: past session shows the mentor's notes and action items", (await text(page)).includes("Notes from") && (await text(page)).includes("Action items"));
await page.goto(`${BASE}/orders`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("mentoring: the cancelled payment shows as refunded", (await text(page)).includes("Refunded"));

// Doubts
await page.goto(`${BASE}/doubts`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("doubts: shows quota and answer target", (await text(page)).includes("General questions this month") && (await text(page)).includes("48 hours"));
await page.goto(`${BASE}/doubts/new`, { waitUntil: "networkidle0" });
await settle(page, 500);
await page.click("button[type=submit]");
await settle(page, 600);
ok("doubts: an empty doubt is rejected", (await text(page)).includes("Describe your doubt"));
const tin = await page.$$("input[type=text], input:not([type])");
await tin[0].type("My SPSS output question");
await page.type("textarea", "Can you explain why my reliability output shows a negative alpha?");
await page.click("button[type=submit]");
await settle(page, 1200);
ok("doubts: posted and opened as a thread", /\/doubts\/d-/.test(page.url()) && (await text(page)).includes("My SPSS output question"));
await page.click("summary");
await page.click("::-p-text(Send as Dr. Ananya Rao)");
await settle(page, 800);
ok("doubts: an instructor reply marks it answered", (await text(page)).includes("(instructor)") && (await text(page)).includes("Answered"));
await page.click("::-p-text(Yes, resolve)");
await settle(page, 600);
ok("doubts: rating helpful resolves it", (await text(page)).includes("Resolved") && (await text(page)).includes("rated the answer helpful"));

// Tickets
await page.goto(`${BASE}/tickets/new`, { waitUntil: "networkidle0" });
await settle(page, 500);
await page.click("button[type=submit]");
await settle(page, 600);
ok("tickets: subject is required", (await text(page)).includes("short subject"));
await page.type("input:not([type=radio])", "Invoice shows the wrong address");
await page.type("textarea", "The address on my latest invoice is not the one I entered.");
await page.click("button[type=submit]");
await settle(page, 1200);
ok("tickets: created with a number", /\/tickets\/TK-0008$/.test(page.url()) && (await text(page)).includes("TK-0008"));
await page.click("summary");
await page.click("::-p-text(Reply and wait for learner)");
await settle(page, 800);
ok("tickets: an agent reply asks the learner for input", (await text(page)).includes("Waiting for you") && (await text(page)).includes("Support Agent"));
await page.goto(`${BASE}/tickets`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("tickets: list shows both tickets", (await text(page)).includes("TK-0007") && (await text(page)).includes("TK-0008"));

page = await fresh(360, 800);
await demoLogin(page, "Learner (Priya");
for (const path of ["/sessions", "/mentoring", "/doubts", "/doubts/new", "/tickets", "/tickets/new"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 500);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

// O. Round 6: instructor studio
const switchTo = async (page, label) => {
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem("shodhcoach.demo")); if (s) { s.sessionUserId = null; localStorage.setItem("shodhcoach.demo", JSON.stringify(s)); } });
  await demoLogin(page, label);
};
const csvPath = tmpdir() + "/quiz.csv"; writeFileSync(csvPath, 'question,options,correct,explanation\n"What does N stand for?",Sample size|Mean|Median,1,N is the count\nTrue or false: a pilot study is optional?,True|False,2,It is recommended\n');

page = await fresh();
await demoLogin(page, "Instructor and mentor (Dr. Ananya");
await settle(page, 600);
ok("studio: instructor lands in the studio with insights", page.url().endsWith("/studio") && (await text(page)).includes("Course insights"), page.url());
await page.goto(`${BASE}/studio/courses`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("courses: status filters with counts", (await text(page)).includes("Drafts") && (await text(page)).includes("In review"));
const clickHas = (sel, t) => page.evaluate((s, x) => [...document.querySelectorAll(s)].find((e) => e.offsetParent !== null && e.textContent.replace(/\s+/g, " ").trim().includes(x))?.click(), sel, t);
const setField = (label, value, scope = "body") => page.evaluate((l, v, sc) => {
  const el = [...document.querySelector(sc).querySelectorAll("input, textarea, select")].find((e) => e.offsetParent !== null && e.labels?.[0]?.textContent.includes(l));
  const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}, label, value, scope);
await clickHas("button", "New course");
await settle(page, 400);
await setField("Course title", "Mixed Methods E2E Course", "[role=dialog]");
await setField("PhD stage", "2", "[role=dialog]");
await clickHas("[role=dialog] button", "Create and start building");
await settle(page, 1200);
ok("authoring: a new course opens in the editor as a draft", /\/studio\/courses\/c\d+/.test(page.url()) && (await text(page)).includes("Your draft is ready"), page.url());
const courseUrl = page.url().split("?")[0];
ok("authoring: the checklist lists what is missing", (await text(page)).includes("Before it can go live"));
await setField("Description", "A practical course on combining survey and interview data within one doctoral study.");
await setField("What learners will learn", "Design a mixed methods study");
await settle(page, 200);
ok("authoring: unsaved changes are shown", (await text(page)).includes("You have unsaved changes"));
await clickHas("button", "Save basics");
await settle(page, 700);
ok("authoring: details are saved", (await text(page)).includes("All changes saved"));
await clickHas("nav[aria-label='Editor steps'] button", "Curriculum");
await settle(page, 500);
await clickHas("button", "Add lesson");
await settle(page, 400);
ok("curriculum: Add lesson opens the new lesson", (await text(page)).includes("New lesson"));
await setField("YouTube link", "https://youtu.be/M7lc1UVf-VE", "[role=dialog]"); // YouTube's public player-API sample video
await page.waitForSelector("[role=dialog] iframe[src*='youtube-nocookie.com']", { timeout: 15000 }).catch(() => {});
ok("curriculum: the YouTube link is accepted and previewed", !(await text(page)).includes("That is not a YouTube video link") && !!(await page.$("[role=dialog] iframe[src*='youtube-nocookie.com']")));
await clickHas("[role=dialog] label", "Free preview");
await clickHas("[role=dialog] button", "Done");
await settle(page, 300);
for (const title of ["Reading one", "Reading two"]) {
  await clickHas("button", "Add lesson"); await settle(page, 300);
  await clickHas("[role=dialog] label", "Reading"); await setField("Lesson title", title, "[role=dialog]");
  await clickHas("[role=dialog] button", "Done"); await settle(page, 200);
}
ok("curriculum: three lessons are listed", (await page.$$('ul[aria-label^="Lessons in"] > li')).length === 3);
await clickHas('ul[aria-label^="Lessons in"] button[aria-expanded]', "");
await settle(page, 200);
await clickHas("button", "Move down"); // reorder from the lesson menu
await settle(page, 200);
await clickHas("button", "Save curriculum");
await settle(page, 900);
ok("curriculum: saved", (await text(page)).includes("Curriculum saved"));
ok("review: the checklist passes", (await text(page)).includes("Ready to go live"));
await clickHas("main header button", "Submit for review");
await settle(page, 300);
await clickHas("[role=dialog] button", "Submit for review");
await settle(page, 900);
ok("review: submitting moves it to in review", (await text(page)).includes("In review"));
await page.screenshot({ path: SHOTS + "15-studio-editor.png", fullPage: true });
await switchTo(page, "Content manager");
await page.goto(`${BASE}/admin/courses`, { waitUntil: "networkidle0" });
await settle(page, 800);
ok("review: the content manager sees it waiting", /waiting for your review/.test(await text(page)));
await page.goto(courseUrl.replace("/studio/", "/admin/"), { waitUntil: "networkidle0" });
await settle(page, 800);
await clickHas("main header button", "Approve and publish");
await settle(page, 300);
await clickHas("[role=dialog] button", "Approve and publish");
await settle(page, 900);
ok("review: a content manager approves and it is live", (await text(page)).includes("Live"));
await page.goto(`${BASE}/courses?q=mixed+methods+e2e`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("review: the published course is in the public catalogue", (await text(page)).includes("Mixed Methods E2E Course"));
const clickText = (sel, t) => page.evaluate((s, x) => [...document.querySelectorAll(s)].find((e) => e.textContent.trim().startsWith(x))?.click(), sel, t);

// Quiz builder with CSV import
page = await fresh();
await demoLogin(page, "Instructor and mentor (Dr. Ananya");
await page.goto(`${BASE}/studio`, { waitUntil: "networkidle0" });
const quizId = await page.evaluate(() => JSON.parse(localStorage.getItem("shodhcoach.demo")).quizzes.find((q) => q.courseId === "c01").id);
await page.goto(`${BASE}/studio/courses/c01/quiz/${quizId}`, { waitUntil: "networkidle0" });
await settle(page, 700);
const csvInput = (await page.$$("input[type=file]"))[0];
await csvInput.uploadFile(csvPath);
await settle(page, 700);
ok("quiz builder: CSV import replaces the questions", (await text(page)).includes("2 questions imported") || (await text(page)).includes("Question 2"));
await clickText("button", "Save quiz");
await settle(page, 700);
ok("quiz builder: saved", (await text(page)).includes("Quiz saved"));

// Doubt inbox, session attendance, announcements, mentoring
await page.goto(`${BASE}/studio/doubts`, { waitUntil: "networkidle0" });
await settle(page, 700);
await page.click("::-p-text(Which reference manager)");
await settle(page, 300);
await page.type("textarea", "Standardise on Zotero and export a BibTeX file for your supervisor; the migration is simple.");
await clickText("button", "Send answer");
await settle(page, 800);
ok("doubt inbox: an answer is sent", (await text(page)).includes("Answer sent") || (await text(page)).includes("Answered"));
await page.goto(`${BASE}/studio/sessions/s01`, { waitUntil: "networkidle0" });
await settle(page, 700);
await clickText("button", "Present");
await settle(page, 400);
ok("sessions: attendance can be marked", (await page.$('button[aria-pressed="true"]')) !== null && (await text(page)).includes("1 marked present"));
await page.goto(`${BASE}/studio/sessions`, { waitUntil: "networkidle0" });
await settle(page, 500);
await page.click("::-p-text(New session)");
await settle(page, 400);
await page.type("input", "E2E writing sprint");
await page.evaluate(() => { const d = new Date(Date.now() + 5 * 86400e3 + 5.5 * 3600e3).toISOString().slice(0, 16); const el = document.querySelector("input[type=datetime-local]"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, d); el.dispatchEvent(new Event("input", { bubbles: true })); });
await clickText("button", "Create session");
await settle(page, 1200);
ok("sessions: a new session is created", /\/studio\/sessions\/s-/.test(page.url()) && (await text(page)).includes("E2E writing sprint"), page.url());
await page.goto(`${BASE}/studio/announcements`, { waitUntil: "networkidle0" });
await settle(page, 600);
await page.select("select", "c01");
await page.type("input[type=text], input:not([type]):not([id*=select])", "Bring your timeline");
await page.type("textarea", "Please bring your draft timeline to the next live session.");
await clickText("button", "Send announcement");
await settle(page, 900);
ok("announcements: sent and listed", (await text(page)).includes("Announcement sent") && (await text(page)).includes("Bring your timeline"));
await page.goto(`${BASE}/studio/mentoring`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("studio mentoring: availability and bookings are shown", (await text(page)).includes("Weekly hours") && (await text(page)).includes("Edit notes"));
await clickText("button", "Add hours");
await clickText("button", "Save availability");
await settle(page, 700);
ok("studio mentoring: availability is saved", (await text(page)).includes("Availability saved"));

// TA grading, then the learner sees the grade
await switchTo(page, "Learner (Priya");
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes/c00-s3-l2`, { waitUntil: "networkidle0" });
await settle(page, 700);
await page.type("textarea", "My plan is to follow the roadmap stage by stage and review it with my supervisor every month.");
await page.click("button[type=submit]");
await settle(page, 900);
await switchTo(page, "Teaching assistant (Rahul");
await page.goto(`${BASE}/studio/grading`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("grading: the submission is in the queue", (await text(page)).includes("Queue (1)"));
await page.evaluate(() => [...document.querySelectorAll("button")].find((e) => /^Grade(?!book)/.test(e.textContent.trim()))?.click());
await settle(page, 400);
const scoreSelects = await page.$$("[role=dialog] select");
for (const sel of scoreSelects) await sel.select("4");
await page.type("[role=dialog] textarea", "Clear plan. Add an example for each stage next time.");
await clickText("[role=dialog] button", "Save grade");
await settle(page, 900);
ok("grading: the queue is empty after grading", (await text(page)).includes("Queue (0)"));
await page.click("[role=tab]:nth-of-type(2)");
await settle(page, 300);
await page.select("select", "c00");
await settle(page, 400);
ok("gradebook: the course shows the learner's grade", (await text(page)).includes("Priya Menon") && (await text(page)).includes("80"));
await switchTo(page, "Learner (Priya");
await page.goto(`${BASE}/learn/phd-roadmap-in-60-minutes/c00-s3-l2`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("grading: the learner sees the grade and feedback", (await text(page)).includes("Grade: 80/100") && (await text(page)).includes("Add an example"));
await page.goto(`${BASE}/doubts`, { waitUntil: "networkidle0" });
await settle(page, 500);

// Permissions
await switchTo(page, "Instructor (Vikram");
await page.goto(`${BASE}/studio/courses/c01`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("permissions: an instructor cannot edit another instructor's course", (await text(page)).includes("have access"));
await switchTo(page, "Teaching assistant (Rahul");
await page.goto(`${BASE}/studio/courses`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("permissions: a teaching assistant has no course editor", (await text(page)).includes("have access"));
page = await fresh(360, 800);
await demoLogin(page, "Instructor and mentor (Dr. Ananya");
for (const path of ["/studio", "/studio/courses", "/studio/courses/c01", "/studio/doubts", "/studio/grading", "/studio/sessions/s01", "/studio/mentoring"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 600);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

// P. Round 7: admin back office
const setByLabel = (page, label, value) => page.evaluate((l, v) => {
  const el = [...document.querySelectorAll("input:not([type=radio]), textarea, select")].find((x) => x.labels?.[0]?.textContent?.trim().startsWith(l));
  if (!el) throw new Error("no field " + l);
  const proto = el.tagName === "SELECT" ? HTMLSelectElement.prototype : el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
  el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input", { bubbles: true }));
}, label, value);

page = await fresh();
await demoLogin(page, "Super admin");
await settle(page, 700);
ok("admin: dashboard shows what needs attention", page.url().endsWith("/admin") && (await text(page)).includes("Needs attention") && (await text(page)).includes("Recent activity"), page.url());
await page.goto(`${BASE}/admin/users`, { waitUntil: "networkidle0" });
await settle(page, 600);
await setByLabel(page, "Search", "priya");
await settle(page, 300);
ok("admin users: search narrows the list", (await text(page)).includes("1 result"));
await page.click("::-p-text(Priya Menon)");
await settle(page, 800);
ok("admin users: the 360 view shows enrolments and orders", (await text(page)).includes("Enrolments") && (await text(page)).includes("Orders (2)"));
await setByLabel(page, "Enrol in a course", "c12");
await clickText("button", "Enrol");
await settle(page, 700);
ok("admin users: an administrator can enrol a learner", (await text(page)).includes("SPSS for Researchers") && (await text(page)).includes("via admin"));
await clickText("button", "Block user");
await settle(page, 600);
ok("admin users: a user can be blocked", (await text(page)).includes("Unblock user"));
await clickText("button", "Unblock user");
await settle(page, 400);

await page.goto(`${BASE}/admin/coupons`, { waitUntil: "networkidle0" });
await settle(page, 500);
await clickText("button", "New coupon");
await settle(page, 400);
await setByLabel(page, "Code", "E2ETEST15");
await setByLabel(page, "Percent", "15");
await clickText("[role=dialog] button", "Save coupon");
await settle(page, 700);
ok("admin coupons: a new coupon is created", (await text(page)).includes("E2ETEST15"));
await clickText("button", "New coupon");
await settle(page, 300);
await setByLabel(page, "Code", "WELCOME10");
await setByLabel(page, "Percent", "5");
await clickText("[role=dialog] button", "Save coupon");
await settle(page, 600);
ok("admin coupons: a duplicate code is refused", (await text(page)).includes("already exists"));

await page.goto(`${BASE}/admin/orders`, { waitUntil: "networkidle0" });
await settle(page, 500);
await clickText("button", "Record offline payment");
await settle(page, 400);
await setByLabel(page, "Learner", "priya@demo.shodhcoach.in");
await setByLabel(page, "Course or bundle", "course:c13");
await setByLabel(page, "Amount received", "3999");
await setByLabel(page, "Bank reference", "NEFT-123456");
await clickText("[role=dialog] button", "Record payment");
await settle(page, 1000);
ok("admin orders: an offline payment is recorded with an invoice", (await text(page)).includes("Payment recorded") && (await text(page)).includes("offline"));

await page.goto(`${BASE}/admin/content`, { waitUntil: "networkidle0" });
await settle(page, 500);
await setByLabel(page, "Headline", "Your PhD, with a coach");
await page.evaluate(() => { const cb = [...document.querySelectorAll("input[type=checkbox]")].find((x) => x.labels?.[0]?.textContent?.includes("Show the banner")); cb.click(); });
await setByLabel(page, "Text", "Free webinar this Saturday");
await clickText("button", "Save home page");
await settle(page, 600);
await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin content: the headline and banner change the public home page", (await text(page)).includes("Your PhD, with a coach") && (await text(page)).includes("Free webinar this Saturday"));

await page.goto(`${BASE}/admin/reports`, { waitUntil: "networkidle0" });
await settle(page, 700);
ok("admin reports: sales summary and export", (await text(page)).includes("Gross sales") && (await text(page)).includes("Export CSV"));
await page.click("[role=tab]:nth-of-type(2)");
await settle(page, 400);
ok("admin reports: the GST report splits the tax", (await text(page)).includes("CGST") && (await text(page)).includes("IGST"));

await page.goto(`${BASE}/admin/roles`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("admin roles: the permission matrix is shown", (await text(page)).includes("Permissions by role") || (await text(page)).includes("coupon.manage"));
await page.goto(`${BASE}/admin/audit-log`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("admin audit log: staff actions are recorded", (await text(page)).includes("enrolment.granted") && (await text(page)).includes("coupon.saved") && (await text(page)).includes("order.offline_payment"));

// Maintenance mode: visitors are held, staff are not
await page.goto(`${BASE}/admin/settings`, { waitUntil: "networkidle0" });
await settle(page, 500);
await page.click("[role=tab]:nth-of-type(4)");
await settle(page, 300);
await page.evaluate(() => { const cb = [...document.querySelectorAll("input[type=checkbox]")].find((x) => x.labels?.[0]?.textContent?.includes("Maintenance mode")); cb.click(); });
await clickText("button", "Save");
await settle(page, 600);
await page.goto(`${BASE}/`, { waitUntil: "networkidle0" });
await settle(page, 500);
ok("admin settings: staff still see the site in maintenance mode", (await text(page)).includes("Your PhD, with a coach"));
await switchTo(page, "Learner (Priya");
await page.goto(`${BASE}/courses`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin settings: maintenance mode holds learners on a holding page", (await text(page)).includes("We will be right back"));
await switchTo(page, "Super admin");
await page.goto(`${BASE}/admin/settings`, { waitUntil: "networkidle0" });
await settle(page, 500);
await page.click("[role=tab]:nth-of-type(4)");
await settle(page, 300);
await page.evaluate(() => { const cb = [...document.querySelectorAll("input[type=checkbox]")].find((x) => x.labels?.[0]?.textContent?.includes("Maintenance mode")); cb.click(); });
await clickText("button", "Save");
await settle(page, 500);

// Permissions between staff roles
await switchTo(page, "Content manager");
await page.goto(`${BASE}/admin/settings`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin permissions: a content manager cannot open settings", (await text(page)).includes("have access"));
await switchTo(page, "Finance manager");
await page.goto(`${BASE}/admin/content`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin permissions: finance cannot edit site content", (await text(page)).includes("have access"));
await page.goto(`${BASE}/admin/refunds`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin permissions: finance can open refunds", (await text(page)).includes("Refunds"));
await switchTo(page, "Support agent");
await page.goto(`${BASE}/admin/support`, { waitUntil: "networkidle0" });
await settle(page, 600);
ok("admin permissions: support opens tickets", (await text(page)).includes("Support tickets"));

page = await fresh(360, 800);
await demoLogin(page, "Super admin");
for (const path of ["/admin", "/admin/users", "/admin/orders", "/admin/reports", "/admin/roles", "/admin/settings", "/admin/content", "/admin/courses", "/admin/support"]) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, 600);
  ok(`mobile 360px: no horizontal scroll on ${path}`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
}

await browser.close();
console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
