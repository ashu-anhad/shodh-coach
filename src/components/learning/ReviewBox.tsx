"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { cn } from "~/lib/cn";
import { errorMessage } from "~/lib/services/base";
import { saveReview } from "~/lib/services/learning";
import { toast } from "~/lib/toast";
import type { Review } from "~/lib/types";

/** Rate and review a course; one review per learner, editable (FR-REV-01..03). */
export function ReviewBox({ courseId, existing }: { courseId: string; existing?: Review }) {
  const [rating, setRating] = useState(existing?.rating ?? 0);
  const [text, setText] = useState(existing?.text ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form noValidate className="grid gap-3" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      setError("");
      try { await saveReview({ courseId, rating, text }); toast.success(existing ? "Review updated" : "Thanks for your review"); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
    }}>
      {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
      <fieldset>
        <legend className="mb-1 font-medium">Your rating</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <label key={n} className="cursor-pointer">
              <input type="radio" name="rating" value={n} className="peer sr-only" checked={rating === n} onChange={() => setRating(n)} />
              <span className={cn("inline-flex size-11 items-center justify-center rounded text-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2", n <= rating ? "text-warning" : "text-neutral-400")} aria-hidden="true">★</span>
              <span className="sr-only">{n} {n === 1 ? "star" : "stars"}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Textarea label="Your review" rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      <Button type="submit" className="self-start" loading={busy}>{existing ? "Update review" : "Submit review"}</Button>
    </form>
  );
}
