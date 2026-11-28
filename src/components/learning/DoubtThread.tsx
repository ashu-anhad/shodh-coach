"use client";

import { useState } from "react";

import { Badge } from "~/components/ui/Card";
import { Button } from "~/components/ui/Button";
import { Textarea } from "~/components/ui/fields";
import { formatDateTime } from "~/lib/format";
import { errorMessage } from "~/lib/services/base";
import { postDoubt, replyToDoubt, resolveDoubt } from "~/lib/services/doubts";
import { toast } from "~/lib/toast";
import type { Doubt } from "~/lib/types";

import { DOUBT_STATUS } from "~/components/support/status";

function Reply({ doubt }: { doubt: Doubt }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <form className="mt-3 grid gap-2" noValidate onSubmit={async (e) => {
      e.preventDefault();
      setError("");
      try { await replyToDoubt(doubt.id, text); setText(""); } catch (err) { setError(errorMessage(err)); }
    }}>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <Textarea label="Reply" rows={2} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="flex gap-2"><Button size="sm" type="submit" variant="secondary">Send reply</Button>
        {doubt.status !== "resolved" && <Button size="sm" type="button" variant="ghost" onClick={() => resolveDoubt(doubt.id)}>Mark as resolved</Button>}</div>
    </form>
  );
}

/** Questions on one lesson, with staff replies (FR-CRS-10). */
export function DoubtThread({ courseId, lessonId, doubts }: { courseId: string; lessonId: string; doubts: Doubt[] }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div className="grid gap-4">
      <form noValidate className="grid gap-2" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        try { await postDoubt({ courseId, lessonId, text }); setText(""); toast.success("Doubt posted. We reply within 48 hours."); } catch (err) { setError(errorMessage(err)); } finally { setBusy(false); }
      }}>
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        <Textarea label="Ask a question about this lesson" rows={3} value={text} onChange={(e) => setText(e.target.value)} />
        <Button type="submit" className="self-start" loading={busy}>Post doubt</Button>
      </form>
      {doubts.length === 0 ? <p className="text-sm text-muted">You have not asked anything on this lesson yet.</p> : (
        <ul className="grid gap-3">
          {doubts.map((d) => (
            <li key={d.id} className="rounded-lg border border-neutral-200 bg-white p-3">
              <div className="flex flex-wrap items-center gap-2"><Badge tone={DOUBT_STATUS[d.status].tone}>{DOUBT_STATUS[d.status].label}</Badge><span className="text-xs text-muted">{formatDateTime(d.createdAt)}</span></div>
              <p className="mt-2">{d.text}</p>
              {d.replies.map((r) => (
                <div key={r.id} className={`mt-2 rounded-md p-2 text-sm ${r.role === "staff" ? "bg-accent-50" : "bg-neutral-50"}`}>
                  <p className="font-medium">{r.byName}{r.role === "staff" && " (instructor)"} <span className="font-normal text-muted">· {formatDateTime(r.createdAt)}</span></p>
                  <p>{r.text}</p>
                </div>
              ))}
              <Reply doubt={d} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
