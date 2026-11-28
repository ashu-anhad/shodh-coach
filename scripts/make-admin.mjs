// Gives an existing account the super admin role: how the first administrator is created on a new database.
// The person signs up on the site first (and verifies their email). Run: npm run db:admin -- someone@example.com
import postgres from "postgres";
import { directUrl } from "./db-url.mjs";

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!email.includes("@")) {
  console.error("Usage: npm run db:admin -- someone@example.com");
  process.exit(2);
}
const url = directUrl();
if (!url) {
  console.error("No database settings in .env.local (DB_HOST and DB_PASSWORD).");
  process.exit(2);
}
const sql = postgres(url, { max: 1, prepare: false, connect_timeout: 15 });
try {
  const [user] = await sql`select id, full_name, roles, status, email_verified from users where lower(email) = ${email}`;
  if (!user) {
    console.error(`No account uses ${email}. Sign up on the site first, then run this again.`);
    process.exitCode = 1;
  } else if (user.status !== "active" || !user.email_verified) {
    console.error(`${email} is ${user.status !== "active" ? user.status : "not verified yet"}. Verify the email (or unblock the account) first.`);
    process.exitCode = 1;
  } else if (user.roles.includes("super_admin")) {
    console.log(`${user.full_name} (${email}) is already a super admin.`);
  } else {
    await sql.begin(async (tx) => {
      await tx`update users set roles = array_append(roles, 'super_admin'::role) where id = ${user.id}`;
      await tx`insert into audit_log (actor_id, action, entity, detail) values (null, 'role.grant', ${`user:${user.id}`}, 'super_admin granted from the command line (npm run db:admin)')`;
    });
    console.log(`${user.full_name} (${email}) is now a super admin. They may need to log in again.`);
  }
} finally {
  await sql.end();
}
