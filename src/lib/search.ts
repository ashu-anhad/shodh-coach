import type { AppState, Bundle, Course, LiveSession, User } from "./types";

// Typo-tolerant keyword search (FR-CAT-03). Every word of the query must match somewhere; a match is an
// exact word, a prefix, a substring, or a word within one or two typos. Fields carry weights.

const normalise = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
const words = (s: string) => (s ? normalise(s).split(" ").filter(Boolean) : []);

export function distance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, row[j]);
    }
    if (rowMin > max) return max + 1;
    prev = row;
  }
  return prev[b.length];
}

function wordScore(token: string, word: string): number {
  if (word === token) return 5;
  if (word.startsWith(token)) return 4;
  if (token.length >= 3 && word.includes(token)) return 3;
  if (token.length >= 4) {
    const allowed = token.length >= 8 ? 2 : 1;
    if (distance(token, word, allowed) <= allowed) return 2;
  }
  return 0;
}

export interface Field {
  text: string | string[];
  weight: number;
}

/** Score one item for a query; 0 means it does not match. */
export function scoreItem(query: string, fields: Field[]): number {
  const tokens = words(query);
  if (!tokens.length) return 0;
  const prepared = fields.map((f) => ({ weight: f.weight, words: words(Array.isArray(f.text) ? f.text.join(" ") : f.text) }));
  let total = 0;
  for (const token of tokens) {
    let best = 0;
    for (const f of prepared) for (const w of f.words) best = Math.max(best, wordScore(token, w) * f.weight);
    if (best === 0) return 0;
    total += best;
  }
  return total;
}

export function rank<T>(items: T[], query: string, fieldsOf: (item: T) => Field[]): T[] {
  return items
    .map((item) => ({ item, score: scoreItem(query, fieldsOf(item)) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.item);
}

export const courseFields = (state: Pick<AppState, "users" | "categories">) => (c: Course): Field[] => [
  { text: c.title, weight: 3 },
  { text: c.subtitle, weight: 1.5 },
  { text: c.tools, weight: 2 },
  { text: c.instructorIds.map((id) => state.users.find((u) => u.id === id)?.fullName ?? ""), weight: 1.5 },
  { text: state.categories.find((x) => x.id === c.categoryId)?.name ?? "", weight: 1 },
  { text: c.outcomes, weight: 0.5 },
  { text: c.description, weight: 0.5 },
];

export interface SearchResults {
  courses: Course[];
  bundles: Bundle[];
  sessions: LiveSession[];
  instructors: User[];
}

/** One search across courses, bundles, live sessions and instructors. */
export function searchAll(state: AppState, query: string): SearchResults {
  const instructorIds = new Set(state.instructors.map((i) => i.userId));
  return {
    courses: rank(state.courses.filter((c) => c.status === "published"), query, courseFields(state)),
    bundles: rank(state.bundles.filter((b) => b.status === "published"), query, (b) => [
      { text: b.title, weight: 3 }, { text: b.subtitle, weight: 1.5 }, { text: b.description, weight: 0.5 },
    ]),
    sessions: rank(state.sessions.filter((s) => s.status === "scheduled"), query, (s) => [
      { text: s.title, weight: 3 }, { text: s.description, weight: 0.5 },
    ]),
    instructors: rank(state.users.filter((u) => instructorIds.has(u.id)), query, (u) => [{ text: u.fullName, weight: 3 }]),
  };
}
