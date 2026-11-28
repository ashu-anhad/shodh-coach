"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { errorMessage } from "~/lib/services/base";
import { submitQuiz } from "~/lib/services/learning";
import type { Quiz, QuizAttempt } from "~/lib/types";

/** Take a quiz and see the marked result with explanations (FR-ASM-01, 03). Retakes are allowed. */
export function QuizPlayer({ quiz, attempts }: { quiz: Quiz; attempts: QuizAttempt[] }) {
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [result, setResult] = useState<QuizAttempt | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const best = attempts.reduce((m, a) => Math.max(m, a.scorePct), 0);

  const choose = (qid: string, oid: string, multi: boolean) =>
    setAnswers((a) => ({ ...a, [qid]: multi ? (a[qid]?.includes(oid) ? a[qid].filter((x) => x !== oid) : [...(a[qid] ?? []), oid]) : [oid] }));

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      setResult(await submitQuiz(quiz.id, answers));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    return (
      <div>
        <p role="status" className={`rounded-md p-4 text-lg font-semibold ${result.passed ? "bg-success-50 text-success-800" : "bg-warning-50 text-warning-800"}`}>
          You scored {result.scorePct}%. {result.passed ? "You passed." : `You need ${quiz.passPct}% to pass. Review the answers and try again.`}
        </p>
        <ol className="mt-4 grid gap-4">
          {quiz.questions.map((q, i) => {
            const given = answers[q.id] ?? [];
            const right = given.length === q.correct.length && given.every((g) => q.correct.includes(g));
            return (
              <li key={q.id} className="rounded-lg border border-neutral-200 bg-white p-4">
                <p className="font-medium">{i + 1}. {q.text}</p>
                <p className={`mt-1 text-sm font-medium ${right ? "text-success" : "text-danger"}`}>{right ? "Correct" : "Not quite"}</p>
                <ul className="mt-2 grid gap-1 text-sm">
                  {q.options.map((o) => (
                    <li key={o.id}>
                      {q.correct.includes(o.id) ? "✓ " : given.includes(o.id) ? "✗ " : "• "}{o.text}
                      {given.includes(o.id) && <span className="text-muted"> (your answer)</span>}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-sm text-muted">{q.explanation}</p>
              </li>
            );
          })}
        </ol>
        <div className="mt-4 flex gap-2">
          {!result.passed && <Button onClick={() => { setResult(null); setAnswers({}); }}>Try again</Button>}
          {result.passed && <Button variant="secondary" onClick={() => { setResult(null); setAnswers({}); }}>Retake the quiz</Button>}
        </div>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <p className="text-sm text-muted">{quiz.questions.length} questions · pass mark {quiz.passPct}%{attempts.length > 0 && <> · {attempts.length} previous {attempts.length === 1 ? "attempt" : "attempts"}, best {best}%</>}</p>
      {error && <p role="alert" className="mt-3 rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <ol className="mt-4 grid gap-4">
        {quiz.questions.map((q, i) => {
          const multi = q.type === "multi";
          return (
            <li key={q.id}>
              <fieldset className="rounded-lg border border-neutral-200 bg-white p-4">
                <legend className="px-1 font-medium">{i + 1}. {q.text}{multi && <span className="text-sm font-normal text-muted"> (select all that apply)</span>}</legend>
                <div className="mt-1 grid gap-1">
                  {q.options.map((o) => (
                    <label key={o.id} className="flex min-h-tap cursor-pointer items-center gap-3 rounded px-2 hover:bg-neutral-50">
                      <input type={multi ? "checkbox" : "radio"} name={q.id} className="size-5" checked={answers[q.id]?.includes(o.id) ?? false} onChange={() => choose(q.id, o.id, multi)} />
                      {o.text}
                    </label>
                  ))}
                </div>
              </fieldset>
            </li>
          );
        })}
      </ol>
      <Button type="submit" className="mt-4" loading={busy}>Submit answers</Button>
    </form>
  );
}
