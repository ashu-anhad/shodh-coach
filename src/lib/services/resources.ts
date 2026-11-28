import { mutate } from "../store";
import type { ResourceItem } from "../types";
import { delay } from "./base";

/** Count a download and return the file's contents. The prototype generates a small placeholder file. */
export async function downloadResource(resource: ResourceItem): Promise<{ filename: string; text: string }> {
  await delay(120);
  mutate((d) => {
    const r = d.resources.find((x) => x.id === resource.id);
    if (r) r.downloads += 1;
  });
  const slug = resource.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  return {
    filename: `${slug}.txt`,
    text: `${resource.title}\n${"=".repeat(resource.title.length)}\n\n${resource.description}\n\n(Prototype placeholder. The real ${resource.format} file is added when the backend is built.)\n`,
  };
}
