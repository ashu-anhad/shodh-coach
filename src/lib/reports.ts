import { STATES } from "~/data/taxonomy";
import { gstRegistered, gstSplit } from "./pricing";
import { allLessons } from "./selectors";
import type { AppState } from "./types";

export interface Range {
  from: string; // yyyy-mm-dd, IST
  to: string;
}
export interface Report {
  columns: string[];
  rows: (string | number)[][];
  summary: { label: string; value: string | number }[];
}

const inr = (paise: number) => Math.round(paise) / 100;
const ist = (iso: string) => new Date(new Date(iso).getTime() + 5.5 * 3600e3).toISOString().slice(0, 10);
const within = (iso: string, r: Range) => ist(iso) >= r.from && ist(iso) <= r.to;
const paid = (o: AppState["orders"][number]) => o.status === "paid" || o.status === "partially_refunded" || o.status === "refunded";
const nameOf = (s: AppState, id: string) => s.users.find((u) => u.id === id)?.fullName ?? id;

export function salesReport(s: AppState, r: Range): Report {
  const orders = s.orders.filter((o) => paid(o) && o.paidAt && within(o.paidAt, r));
  const gross = orders.reduce((t, o) => t + o.totalPaise, 0);
  const refunded = orders.reduce((t, o) => t + (o.refundedPaise ?? 0), 0);
  return {
    columns: ["Order", "Date", "Learner", "Items", "Method", "Coupon", "Discount (₹)", "Total (₹)", "Refunded (₹)", "Status"],
    rows: orders.map((o) => [o.orderNo, ist(o.paidAt!), nameOf(s, o.userId), o.items.map((i) => i.title).join("; "), o.method ?? "", o.couponCode ?? "", inr(o.discountPaise), inr(o.totalPaise), inr(o.refundedPaise ?? 0), o.status]),
    summary: [{ label: "Orders", value: orders.length }, { label: "Gross sales (₹)", value: inr(gross) }, { label: "Refunded (₹)", value: inr(refunded) }, { label: "Net sales (₹)", value: inr(gross - refunded) }],
  };
}

/** GST register: tax split by invoice, using the seller state from settings (FR-RPT GST). */
export function gstReport(s: AppState, r: Range): Report {
  const seller = s.settings.tax.stateCode;
  const orders = s.orders.filter((o) => o.invoiceNo && o.paidAt && within(o.paidAt, r));
  const rows = orders.map((o) => {
    const same = o.billing.stateCode === seller;
    const registered = gstRegistered(o.seller ?? s.settings.tax);
    const parts = o.items.map((i) => gstSplit(i.totalPaise, registered ? (i.gstRateBp ?? s.settings.tax.defaultRateBp) : 0, same));
    const sum = parts.reduce((a, p) => ({ t: a.t + p.taxablePaise, c: a.c + p.cgstPaise, g: a.g + p.sgstPaise, i: a.i + p.igstPaise }), { t: 0, c: 0, g: 0, i: 0 });
    return [o.invoiceNo!, ist(o.paidAt!), o.billing.name, o.billing.gstin ?? "", STATES.find((x) => x.code === o.billing.stateCode)?.name ?? o.billing.stateCode, inr(sum.t), inr(sum.c), inr(sum.g), inr(sum.i), inr(o.totalPaise)] as (string | number)[];
  });
  const col = (i: number) => rows.reduce((t, x) => t + (x[i] as number), 0);
  const credits = s.refunds.filter((x) => x.status === "approved" && x.decidedAt && within(x.decidedAt, r));
  return {
    columns: ["Invoice", "Date", "Buyer", "Buyer GSTIN", "Place of supply", "Taxable (₹)", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total (₹)"],
    rows,
    summary: [{ label: "Invoices", value: rows.length }, { label: "Taxable value (₹)", value: Math.round(col(5) * 100) / 100 }, { label: "CGST (₹)", value: Math.round(col(6) * 100) / 100 }, { label: "SGST (₹)", value: Math.round(col(7) * 100) / 100 }, { label: "IGST (₹)", value: Math.round(col(8) * 100) / 100 }, { label: "Credit notes", value: credits.length }],
  };
}

export function learnersReport(s: AppState, r: Range): Report {
  const learners = s.users.filter((u) => u.roles.includes("learner"));
  const fresh = learners.filter((u) => within(u.createdAt, r));
  return {
    columns: ["Name", "Email", "Joined", "Stage", "Courses", "Completed", "Membership", "Status"],
    rows: fresh.map((u) => {
      const e = s.enrolments.filter((x) => x.userId === u.id && x.status === "active");
      return [u.fullName, u.email, ist(u.createdAt), s.stages.find((x) => x.id === u.profile?.stageId)?.title ?? "", e.length, e.filter((x) => x.completedAt).length, s.subscriptions.some((x) => x.userId === u.id && x.status !== "expired") ? "Yes" : "No", u.status];
    }),
    summary: [{ label: "New learners", value: fresh.length }, { label: "All learners", value: learners.length }, { label: "Onboarded", value: fresh.filter((u) => u.onboarded).length }],
  };
}

export function coursesReport(s: AppState, r: Range): Report {
  const rows = s.courses.filter((c) => c.status !== "archived").map((c) => {
    const lessons = allLessons(c).length;
    const enrols = s.enrolments.filter((e) => e.courseId === c.id && e.status === "active");
    const inRange = enrols.filter((e) => within(e.startsAt, r));
    const sales = s.orders.filter((o) => paid(o) && o.paidAt && within(o.paidAt, r)).flatMap((o) => o.items).filter((i) => i.type === "course" && i.id === c.id).reduce((t, i) => t + i.totalPaise, 0);
    const done = enrols.length ? Math.round((enrols.filter((e) => e.completedAt).length / enrols.length) * 100) : 0;
    return [c.title, c.status, lessons, inRange.length, enrols.length, `${done}%`, c.ratingCount ? c.rating.toFixed(1) : "", inr(sales)] as (string | number)[];
  });
  return { columns: ["Course", "Status", "Lessons", "New enrolments", "All enrolments", "Completed", "Rating", "Sales (₹)"], rows, summary: [{ label: "Courses", value: rows.length }, { label: "New enrolments", value: rows.reduce((t, x) => t + (x[3] as number), 0) }, { label: "Sales (₹)", value: Math.round(rows.reduce((t, x) => t + (x[7] as number), 0) * 100) / 100 }] };
}

export function liveReport(s: AppState, r: Range): Report {
  const sessions = s.sessions.filter((x) => within(x.startsAt, r));
  const rows = sessions.map((x) => {
    const regs = s.registrations.filter((g) => g.sessionId === x.id && g.status !== "cancelled" && g.status !== "waitlist");
    const attended = regs.filter((g) => g.status === "attended").length;
    const fb = s.sessionFeedback.filter((f) => f.sessionId === x.id);
    return [x.title, ist(x.startsAt), x.type, x.status, regs.length, attended, regs.length ? `${Math.round((attended / regs.length) * 100)}%` : "", fb.length ? (fb.reduce((t, f) => t + f.rating, 0) / fb.length).toFixed(1) : ""] as (string | number)[];
  });
  return { columns: ["Session", "Date", "Type", "Status", "Registered", "Attended", "Attendance", "Avg feedback"], rows, summary: [{ label: "Sessions", value: rows.length }, { label: "Registrations", value: rows.reduce((t, x) => t + (x[4] as number), 0) }] };
}

export function supportReport(s: AppState, r: Range): Report {
  const tickets = s.tickets.filter((t) => within(t.createdAt, r));
  const rows = tickets.map((t) => {
    const first = t.messages.find((m) => m.role === "staff");
    const hrs = first ? Math.round(((new Date(first.createdAt).getTime() - new Date(t.createdAt).getTime()) / 3600e3) * 10) / 10 : "";
    return [t.ticketNo, ist(t.createdAt), nameOf(s, t.userId), t.category, t.priority, t.status, hrs];
  });
  const doubts = s.doubts.filter((d) => within(d.createdAt, r));
  const answered = rows.filter((x) => x[6] !== "");
  return {
    columns: ["Ticket", "Opened", "Learner", "Category", "Priority", "Status", "First reply (hours)"], rows,
    summary: [{ label: "Tickets", value: tickets.length }, { label: "Open tickets", value: tickets.filter((t) => t.status === "open").length }, { label: "Avg first reply (hours)", value: answered.length ? Math.round((answered.reduce((t, x) => t + (x[6] as number), 0) / answered.length) * 10) / 10 : "None" }, { label: "Doubts", value: doubts.length }, { label: "Doubts resolved", value: doubts.filter((d) => d.status === "resolved").length }],
  };
}

export const REPORTS = { sales: salesReport, gst: gstReport, learners: learnersReport, courses: coursesReport, live: liveReport, support: supportReport } as const;
export type ReportKey = keyof typeof REPORTS;
