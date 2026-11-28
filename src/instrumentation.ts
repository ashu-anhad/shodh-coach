/**
 * Runs once when the server starts. With DATABASE_URL=pglite://memory (development only) it starts an in-memory
 * PostgreSQL with the real migrations, so the app can run in API mode without any external database.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (!process.env.DATABASE_URL?.startsWith("pglite:")) return;
  if (process.env.NODE_ENV === "production") throw new Error("The in-memory database is for development only.");
  const [{ createTestDb }, { setDatabase }, schema, { ROLE_PERMISSIONS }] = await Promise.all([import("./server/db/testing"), import("./server/db/client"), import("./server/db/schema"), import("./data/roles")]);
  const { db } = await createTestDb();
  await db.insert(schema.rolePermissions).values(Object.entries(ROLE_PERMISSIONS).flatMap(([role, perms]) => perms.map((permission) => ({ role: role as never, permission }))));
  setDatabase(db);
  console.log("[dev] in-memory PostgreSQL ready");
}
