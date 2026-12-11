import { describe, expect, it } from "vitest";

import { createSeedState } from "~/data/seed";
import { courseInsights, courseReadiness, parseCsv, parseQuizCsv, quizToCsv, rubricGrade, scopedCourses, slugify, toCsv } from "./studio";

const state = createSeedState();
const user = (id: string) => state.users.find((u) => u.id === id)!;

describe("scope", () => {
  it("shows instructors their own courses, managers all, and TAs the published ones", () => {
    const own = scopedCourses(state, user("u-vikram"));
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((c) => c.instructorIds.includes("u-vikram"))).toBe(true);
    expect(scopedCourses(state, user("u-content"))).toHaveLength(state.courses.length);
    expect(scopedCourses(state, user("u-ta")).every((c) => c.status === "published")).toBe(true);
    expect(scopedCourses(state, user("u-priya"))).toHaveLength(0);
  });
});

describe("csv", () => {
  it("handles quotes, commas and line breaks", () => {
    const text = 'a,"b, c","say ""hi"""\n1,2,3\n';
    expect(parseCsv(text)).toEqual([["a", "b, c", 'say "hi"'], ["1", "2", "3"]]);
    expect(parseCsv(toCsv([["a", "b, c", 'say "hi"']]))).toEqual([["a", "b, c", 'say "hi"']]);
  });
  it("imports quiz questions and guesses the type", () => {
    const { questions, errors } = parseQuizCsv(
      'question,options,correct,explanation\n"What is N?",Sample size|Mean|Median,1,N is the count\nTrue or false?,True|False,1,Yes\n"Pick all primes",2|3|4|5,1|2|4,Primes\n', "qz",
    );
    expect(errors).toEqual([]);
    expect(questions.map((q) => q.type)).toEqual(["single", "true_false", "multi"]);
    expect(questions[2].correct).toEqual(["qz-q3-o1", "qz-q3-o2", "qz-q3-o4"]);
  });
  it("reports bad rows with their line number", () => {
    const { questions, errors } = parseQuizCsv("question,options,correct,explanation\nQ1,Only one,1,x\nQ2,A|B,5,x\nQ3,A|B|C,1|2,x,single\n,A|B,1,x\n", "qz");
    expect(questions).toHaveLength(0);
    expect(errors).toHaveLength(4);
    expect(errors[0]).toContain("Row 2");
    expect(errors[1]).toContain("between 1 and 2");
    expect(errors[2]).toContain("multiple-answer");
  });
  it("round-trips a quiz through CSV", () => {
    const { questions } = parseQuizCsv("Q1,A|B|C,2,because\nQ2,A|B|C,1|3,both", "qz");
    const csv = quizToCsv({ id: "qz", courseId: "c", lessonId: "l", title: "t", passPct: 60, questions });
    expect(parseQuizCsv(csv, "qz").questions.map((q) => q.correct.length)).toEqual([1, 2]);
  });
});

describe("readiness", () => {
  it("lists what a draft is missing, and passes a published course", () => {
    const draft = { ...state.courses[1], title: "Hi", description: "short", outcomes: [], sections: [] };
    const r = courseReadiness(state, draft);
    expect(r.ok).toBe(false);
    expect(r.problems.length).toBeGreaterThanOrEqual(4);
    const full = state.courses.find((c) => c.id === "c05")!;
    expect(courseReadiness({ ...state, quizzes: state.quizzes }, { ...full, sections: full.sections.map((s) => ({ ...s, lessons: s.lessons.map((l) => ({ ...l, youtubeId: "aBc_123-xYz" })) })) }).ok).toBe(true);
  });
});

describe("grading and insights", () => {
  it("turns rubric scores into a percentage", () => {
    expect(rubricGrade([5, 5, 5, 5])).toBe(100);
    expect(rubricGrade([4, 3, 5, 4])).toBe(80);
    expect(rubricGrade([])).toBe(0);
  });
  it("computes course insights from enrolments, progress and orders", () => {
    const i = courseInsights(state, state.courses.find((c) => c.id === "c01")!);
    expect(i.enrolled).toBe(2); // Priya, and Divya through her Premium membership
    expect(i.completed).toBe(1);
    expect(i.completionPct).toBe(50);
    expect(i.revenuePaise).toBe(149900);
    expect(i.avgQuizPct).toBe(100);
  });
  it("makes web addresses", () => {
    expect(slugify("  Mixed-Methods: A Guide (2026)! ")).toBe("mixed-methods-a-guide-2026");
  });
});
