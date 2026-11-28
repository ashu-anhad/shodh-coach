// Builds the direct database URL. Parts (DB_HOST, DB_PASSWORD ...) win, so a password with special characters is encoded for you.
export function directUrl(env = process.env) {
  if (env.DB_HOST && env.DB_PASSWORD) {
    const user = encodeURIComponent(env.DB_USER ?? "postgres");
    return `postgresql://${user}:${encodeURIComponent(env.DB_PASSWORD)}@${env.DB_HOST}:${env.DB_PORT ?? 5432}/${env.DB_NAME ?? "postgres"}`;
  }
  return env.DATABASE_DIRECT_URL ?? env.DATABASE_URL;
}
