import { sql } from "drizzle-orm";

import { AppError } from "~/lib/errors";
import type { Db } from "../db/client";
import { rowsOf } from "../db/rows";

export interface SearchHit { id: string; slug?: string; title: string; score: number }
export interface SearchResults { courses: SearchHit[]; bundles: SearchHit[]; sessions: SearchHit[]; instructors: SearchHit[] }

const MIN_SCORE = 0.9; // about 0.3 trigram similarity, or a whole-word match

/**
 * One search over courses, bundles, live sessions and instructors. A word match (full-text, accent-insensitive) counts most,
 * and trigram similarity forgives typos ("litrature" still finds literature). Drafts and cancelled sessions never appear.
 */
export async function searchCatalogue(db: Db, query: string, limit = 12): Promise<SearchResults> {
  const q = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (q.length < 2) throw new AppError("query_too_short", "Type at least two characters to search.", 422);
  if (q.length > 100) throw new AppError("query_too_long", "That search is too long.", 422);
  const score = (fields: ReturnType<typeof sql>, text: ReturnType<typeof sql>) => sql`(
      3 * greatest(extensions.similarity(extensions.unaccent(lower(${fields})), extensions.unaccent(${q})), extensions.word_similarity(extensions.unaccent(${q}), extensions.unaccent(lower(${fields}))))
      + case when to_tsvector('simple', extensions.unaccent(${text})) @@ plainto_tsquery('simple', extensions.unaccent(${q})) then 1.5 else 0 end
      + case when extensions.unaccent(lower(${text})) like '%' || extensions.unaccent(${q}) || '%' then 0.5 else 0 end)`;
  const run = async (from: ReturnType<typeof sql>, titleCol: ReturnType<typeof sql>, textCol: ReturnType<typeof sql>, extra: ReturnType<typeof sql>, slug: boolean) => {
    const res = await db.execute(sql`select id, ${slug ? sql`slug` : sql`null::text`} as slug, ${titleCol} as title, ${score(titleCol, textCol)} as score ${from} where ${extra} order by score desc limit ${limit}`);
    return rowsOf<{ id: string; slug: string | null; title: string; score: number | string }>(res).map((r) => ({ id: r.id, slug: r.slug ?? undefined, title: r.title, score: Number(r.score) })).filter((h) => h.score >= MIN_SCORE);
  };
  const [courses, bundles, sessions, instructors] = await Promise.all([
    run(sql`from courses`, sql`title`, sql`title || ' ' || subtitle || ' ' || array_to_string(tools, ' ') || ' ' || description`, sql`status = 'published'`, true),
    run(sql`from bundles`, sql`title`, sql`title || ' ' || subtitle || ' ' || description`, sql`status = 'published'`, true),
    run(sql`from live_sessions`, sql`title`, sql`title || ' ' || description`, sql`status <> 'cancelled'`, true),
    run(sql`from (select u.id as id, u.full_name as full_name, p.headline as headline from users u join instructor_profiles p on p.user_id = u.id) people`, sql`full_name`, sql`full_name || ' ' || headline`, sql`true`, false),
  ]);
  return { courses, bundles, sessions, instructors };
}
