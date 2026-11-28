"use client";

import { useId, useState } from "react";

import { checkFiles, MAX_ATTACHMENTS, MAX_FILE_MB, type UploadedFile } from "~/lib/support";

/** Attachment picker. The files are sent to the server in API mode; the demo keeps only their names and sizes. */
export function FilePicker({ files, onChange }: { files: UploadedFile[]; onChange: (files: UploadedFile[]) => void }) {
  const id = useId();
  const [error, setError] = useState("");
  return (
    <div>
      <label htmlFor={id} className="block font-medium">Attachments (optional)</label>
      <p className="text-sm text-muted">Up to {MAX_ATTACHMENTS} files, {MAX_FILE_MB} MB in total: images, PDF, Word, Excel, CSV or SPSS output.</p>
      <input id={id} type="file" multiple className="mt-1 block min-h-tap" onChange={(e) => {
        const picked = [...(e.target.files ?? [])].map((f) => ({ name: f.name, size: f.size, file: f }));
        const next = [...files, ...picked];
        const problem = checkFiles(next);
        setError(problem ?? "");
        if (!problem) onChange(next);
        e.target.value = "";
      }} />
      {error && <p role="alert" className="mt-1 text-sm text-danger">{error}</p>}
      {files.length > 0 && (
        <ul className="mt-2 grid gap-1 text-sm" aria-label="Attached files">
          {files.map((f) => <li key={f.name} className="flex items-center gap-2">{f.name} <button type="button" className="min-h-tap underline" onClick={() => onChange(files.filter((x) => x.name !== f.name))}>Remove<span className="sr-only"> {f.name}</span></button></li>)}
        </ul>
      )}
    </div>
  );
}
