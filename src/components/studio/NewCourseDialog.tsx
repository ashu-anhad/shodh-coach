"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "~/components/ui/Button";
import { Modal } from "~/components/ui/Modal";
import { Input, Select } from "~/components/ui/fields";
import { useAppState, useCurrentUser } from "~/lib/hooks";
import { can } from "~/lib/permissions";
import { errorMessage } from "~/lib/services/base";
import { createCourse } from "~/lib/services/studio";
import { useCoursesBase } from "./courseBase";

/** Step one of a new course: only what is needed to start. Everything can be changed later in the editor. */
export function NewCourseDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const base = useCoursesBase();
  const { user } = useCurrentUser();
  const stages = useAppState((s) => s.stages);
  const categories = useAppState((s) => s.categories);
  const instructors = useAppState((s) => s.instructors);
  const users = useAppState((s) => s.users);
  const manage = !!user && can(user, "course.manage");
  const [title, setTitle] = useState("");
  const [stageId, setStageId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [instructorId, setInstructorId] = useState("");
  const [paid, setPaid] = useState(false);
  const [price, setPrice] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const e: Record<string, string> = {};
    if (title.trim().length < 5) e.title = "Give the course a title of at least 5 characters.";
    if (!stageId) e.stage = "Choose the PhD stage this course is for.";
    if (paid && !(Number(price) > 0)) e.price = "Enter a price in rupees, or choose Free.";
    if (manage && instructors.length && !instructorId) e.instructor = "Choose who teaches it.";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setError("");
    try {
      const c = await createCourse({ title, stageId: Number(stageId), categoryId: categoryId || undefined, instructorId: instructorId || undefined, pricePaise: paid ? Math.round(Number(price) * 100) : 0 });
      router.push(`${base}/${c.id}?new=1`);
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title="New course" description="Start with the basics. You can change all of this later.">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        {error && <p role="alert" className="rounded-md bg-danger-50 p-3 text-sm text-danger-800">{error}</p>}
        <Input label="Course title" placeholder="e.g. Writing a strong literature review" value={title} error={errors.title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        <Select label="PhD stage" value={stageId} error={errors.stage} onChange={(e) => setStageId(e.target.value)} placeholder="Choose a stage" options={stages.map((s) => ({ value: String(s.id), label: `${s.id}. ${s.title}` }))} />
        <Select label="Category" hint="Optional" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} placeholder="No category yet" options={categories.map((c) => ({ value: c.id, label: c.name }))} />
        {manage && <Select label="Instructor" value={instructorId} error={errors.instructor} onChange={(e) => setInstructorId(e.target.value)} placeholder="Choose an instructor" options={instructors.map((p) => ({ value: p.userId, label: users.find((u) => u.id === p.userId)?.fullName ?? p.userId }))} />}
        <fieldset>
          <legend className="mb-1 font-medium">Price</legend>
          <div className="flex flex-wrap gap-2">
            {[{ v: false, l: "Free" }, { v: true, l: "Paid" }].map((o) => (
              <label key={o.l} className={`flex min-h-tap cursor-pointer items-center gap-2 rounded-md border px-4 ${paid === o.v ? "border-accent bg-accent-50" : "border-neutral-300"}`}>
                <input type="radio" name="new-course-price" checked={paid === o.v} onChange={() => setPaid(o.v)} />{o.l}
              </label>
            ))}
          </div>
          {paid && <div className="mt-2"><Input label="Price (₹, including GST)" inputMode="decimal" value={price} error={errors.price} onChange={(e) => setPrice(e.target.value)} /></div>}
        </fieldset>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>Create and start building</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
        </div>
        <p className="text-sm text-muted">The course is saved as a Draft. Only the course team can see it until it is published.</p>
      </form>
    </Modal>
  );
}
