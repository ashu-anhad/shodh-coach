"use client";

import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { api, apiForm } from "~/lib/api/client";
import { API_MODE } from "~/lib/api/mode";
import { errorMessage } from "~/lib/services/base";

/** The PDF or file of a lesson (API mode): uploaded at once (4 MB), and downloaded by learners from the player. */
export function LessonFileUpload({ lessonId, type, fileName, onChange }: { lessonId: string; type: "pdf" | "file"; fileName?: string; onChange: (fileName: string | undefined) => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  if (!API_MODE) return <p className="text-sm text-muted">The prototype keeps no file. Learners download a placeholder.</p>;
  const id = `lesson-file-${lessonId}`;
  const upload = async (file: File) => {
    setBusy(true);
    setProblem("");
    try {
      const form = new FormData();
      form.set("data", "{}");
      form.append("files", file);
      onChange((await apiForm<{ fileName: string }>(`/api/studio/lessons/${encodeURIComponent(lessonId)}/file`, form)).fileName);
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div>
      <label htmlFor={id} className="block font-medium">{type === "pdf" ? "PDF" : "File"}</label>
      <input id={id} type="file" disabled={busy} accept={type === "pdf" ? ".pdf,application/pdf" : ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.sav,.spv,.txt,.zip"} className="mt-1 block min-h-tap" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void upload(f); }} />
      <p role="status" className="mt-1 text-sm">{busy ? "Uploading…" : fileName ? <span className="text-success">Uploaded: {fileName}</span> : <span className="text-muted">No file yet. Up to 4 MB. Save the curriculum first for a new lesson.</span>}</p>
      {problem && <p role="alert" className="mt-1 text-sm text-danger">{problem}</p>}
      {fileName && !busy && <Button type="button" size="sm" variant="ghost" onClick={async () => { try { await api("DELETE", `/api/studio/lessons/${encodeURIComponent(lessonId)}/file`); onChange(undefined); } catch (e) { setProblem(errorMessage(e)); } }}>Remove the file</Button>}
    </div>
  );
}
