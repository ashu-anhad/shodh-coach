/** "Files: a.pdf, b.csv", with download links where the server stores the file (API mode). */
export function AttachmentList({ names, urls, className = "text-sm text-muted" }: { names?: string[]; urls?: string[]; className?: string }) {
  if (!names?.length) return null;
  return (
    <p className={className}>
      Files:{" "}
      {names.map((name, i) => (
        <span key={`${name}-${i}`}>
          {i > 0 && ", "}
          {urls?.[i] ? <a className="underline" href={urls[i]} download>{name}<span className="sr-only"> (download)</span></a> : name}
        </span>
      ))}
    </p>
  );
}
