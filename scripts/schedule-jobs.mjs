// Schedules the job runner in Supabase: pg_cron calls GET {APP_URL}/api/jobs/run every minute through pg_net, with
// CRON_SECRET kept in Supabase Vault (never in the cron table). Reads .env.local.
//   npm run db:schedule              show what would be done (changes nothing)
//   npm run db:schedule -- --apply   create or update the schedule
//   npm run db:schedule -- --status  show the schedule and the last runs
//   npm run db:schedule -- --remove  stop calling the job runner
import postgres from "postgres";
import { directUrl } from "./db-url.mjs";

const JOB = "shodhcoach-jobs";
const SECRET_NAMES = { url: "shodhcoach_app_url", secret: "shodhcoach_cron_secret" };
const mode = process.argv.includes("--apply") ? "apply" : process.argv.includes("--remove") ? "remove" : process.argv.includes("--status") ? "status" : "plan";

const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
const cronSecret = process.env.CRON_SECRET ?? "";
if (mode === "apply" || mode === "plan") {
  if (!/^https:\/\//.test(appUrl)) fail("APP_URL must be the live https address (for example https://www.shodhcoach.com).");
  if (cronSecret.length < 16) fail("CRON_SECRET must be set (at least 16 characters) and be the same value as in Vercel.");
}
const url = directUrl();
if (!url) fail("No database settings. Fill DB_HOST and DB_PASSWORD (or DATABASE_DIRECT_URL) in .env.local.");

// The command pg_cron runs. Both values are read from Vault at run time.
const command = `select net.http_get(
  url := (select decrypted_secret from vault.decrypted_secrets where name = '${SECRET_NAMES.url}') || '/api/jobs/run',
  headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = '${SECRET_NAMES.secret}')),
  timeout_milliseconds := 55000
)`;

if (mode === "plan") {
  console.log(`Would enable pg_cron and pg_net, store APP_URL (${appUrl}) and CRON_SECRET in Vault, and schedule "${JOB}" every minute:\n\n${command}\n\nRun with --apply to do it.`);
  process.exit(0);
}

const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
try {
  if (mode === "apply") {
    await sql`create extension if not exists pg_cron`;
    await sql`create extension if not exists pg_net`;
    await putSecret(SECRET_NAMES.url, appUrl);
    await putSecret(SECRET_NAMES.secret, cronSecret);
    await sql`select cron.schedule(${JOB}, '* * * * *', ${command})`;
    console.log(`Scheduled "${JOB}" every minute. Check it in a few minutes with: npm run db:schedule -- --status`);
  } else if (mode === "remove") {
    const found = await sql`select jobid from cron.job where jobname = ${JOB}`;
    if (found.length) await sql`select cron.unschedule(${JOB})`;
    console.log(found.length ? `Removed "${JOB}". The secrets stay in Vault.` : `"${JOB}" was not scheduled.`);
  } else {
    const jobs = await sql`select jobid, schedule, active from cron.job where jobname = ${JOB}`;
    if (!jobs.length) console.log(`"${JOB}" is not scheduled.`);
    else {
      console.log(`"${JOB}": ${jobs[0].schedule}, ${jobs[0].active ? "active" : "paused"}`);
      const runs = await sql`select status, start_time, return_message from cron.job_run_details where jobid = ${jobs[0].jobid} order by start_time desc limit 5`;
      for (const r of runs) console.log(`  ${r.start_time.toISOString()}  ${r.status}  ${r.return_message ?? ""}`);
      const replies = await sql`select status_code, created from net._http_response order by created desc limit 5`.catch(() => []);
      for (const r of replies) console.log(`  reply ${r.status_code} at ${r.created.toISOString()}`);
    }
  }
} catch (e) {
  console.error(`Failed: ${e.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}

async function putSecret(name, value) {
  const [existing] = await sql`select id from vault.secrets where name = ${name}`;
  if (existing) await sql`select vault.update_secret(${existing.id}, ${value})`;
  else await sql`select vault.create_secret(${value}, ${name})`;
}

function fail(message) {
  console.error(message);
  process.exit(2);
}
