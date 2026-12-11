import { and, eq } from "drizzle-orm";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";

import { STATES } from "~/data/taxonomy";
import { AppError } from "~/lib/errors";
import { gstRegistered, gstSplit, sumGst, type GstSplit } from "~/lib/pricing";
import type { Db } from "../db/client";
import * as t from "../db/schema";
import { orderFor } from "./orders";
import { siteSettings, type OrderDto } from "./state";

/*
 * PDFs drawn with pdf-lib (pure JavaScript, so it runs in a serverless function). The standard PDF fonts cover Latin text
 * only: other characters (for example a name in Devanagari) are left out, and amounts use "Rs." because the fonts have no
 * rupee sign. Embedding a Unicode font is a later improvement (docs/decisions.md).
 */

const A4: [number, number] = [595.28, 841.89];
const INK = rgb(0.1, 0.12, 0.16);
const MUTED = rgb(0.4, 0.43, 0.48);
const LINE = rgb(0.82, 0.84, 0.87);

const ist = (d: Date | string) => new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(d));
const money = (paise: number) => `Rs. ${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const stateName = (code: string) => STATES.find((s) => s.code === code)?.name ?? code;

/** Drops characters the standard font cannot draw, instead of failing the whole document. */
function printable(font: PDFFont, text: string) {
  let out = "";
  for (const ch of text.replace(/₹/g, "Rs. ").replace(/[\u2018\u2019]/g, "'").replace(/[\u201C\u201D]/g, '"')) {
    try { font.encodeText(ch); out += ch; } catch { /* not in the font */ }
  }
  return out;
}

class Writer {
  constructor(public page: PDFPage, private font: PDFFont, private bold: PDFFont) {}
  text(s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; align?: "left" | "right" | "center"; maxWidth?: number } = {}) {
    const font = o.bold ? this.bold : this.font;
    const size = o.size ?? 10;
    let str = printable(font, s);
    if (o.maxWidth && font.widthOfTextAtSize(str, size) > o.maxWidth) {
      while (str.length > 1 && font.widthOfTextAtSize(`${str}...`, size) > o.maxWidth) str = str.slice(0, -1);
      str = `${str.trimEnd()}...`;
    }
    const w = font.widthOfTextAtSize(str, size);
    const at = o.align === "right" ? x - w : o.align === "center" ? x - w / 2 : x;
    this.page.drawText(str, { x: at, y, size, font, color: o.color ?? INK });
  }
  /** Wraps a paragraph to the width; returns the y below it. */
  para(s: string, x: number, y: number, width: number, o: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number } = {}) {
    const font = o.bold ? this.bold : this.font;
    const size = o.size ?? 10;
    let line = "";
    for (const word of printable(font, s).split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(next, size) > width && line) {
        this.page.drawText(line, { x, y, size, font, color: o.color ?? INK });
        y -= size + (o.gap ?? 4);
        line = word;
      } else line = next;
    }
    if (line) {
      this.page.drawText(line, { x, y, size, font, color: o.color ?? INK });
      y -= size + (o.gap ?? 4);
    }
    return y;
  }
  rule(y: number, x1 = 40, x2 = A4[0] - 40) { this.page.drawLine({ start: { x: x1, y }, end: { x: x2, y }, thickness: 0.7, color: LINE }); }
}

async function newDoc(title: string, size: [number, number] = A4) {
  const doc = await PDFDocument.create();
  doc.setTitle(title);
  doc.setProducer("ShodhCoach");
  doc.setCreator("ShodhCoach");
  const page = doc.addPage(size);
  const w = new Writer(page, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));
  return { doc, w };
}

export interface Line { title: string; gst: GstSplit; totalPaise: number; rateBp: number }

/**
 * The shared layout of an invoice and a credit note: seller, buyer, place of supply, SAC, and the GST split per line.
 * A seller with no GSTIN (stored with the order when it was paid) issues a bill of supply: no GSTIN and no GST columns.
 */
async function taxDocument(kind: "Tax invoice" | "Credit note", order: OrderDto, number: string, date: Date | string, lines: Line[], notes: string[]) {
  const seller = order.seller;
  if (!seller) throw new AppError("no_invoice", "This order has no invoice.", 404);
  const registered = gstRegistered(seller);
  const invoice = kind === "Tax invoice";
  const title = invoice && !registered ? "Bill of supply" : kind;
  const same = order.billing.stateCode === seller.stateCode;
  const { doc, w } = await newDoc(`${title} ${number}`);
  const right = A4[0] - 40;
  let y = A4[1] - 56;
  w.text(title.toUpperCase(), 40, y, { size: 16, bold: true });
  w.text(invoice ? "Original for recipient" : `Issued against the ${registered ? "invoice" : "bill"} below`, right, y + 2, { size: 8, color: MUTED, align: "right" });
  y -= 24;
  w.text(seller.legalName, 40, y, { bold: true });
  const meta: [string, string][] = [[invoice ? (registered ? "Invoice no" : "Bill no") : "Credit note no", number], ["Date", ist(date)], ["Order", order.orderNo]];
  if (!invoice) meta.push([registered ? "Against invoice" : "Against bill", `${order.invoiceNo} (${ist(order.paidAt ?? order.createdAt)})`]);
  meta.forEach(([k, v], i) => { w.text(k, right - 150, y - i * 14, { size: 9, color: MUTED }); w.text(v, right, y - i * 14, { size: 9, bold: true, align: "right" }); });
  y = w.para(seller.address, 40, y - 14, 260, { size: 9 });
  w.text(registered ? `GSTIN ${seller.gstin}` : "Not registered under GST", 40, y, { size: 9 });
  y = Math.min(y, A4[1] - 80 - meta.length * 14) - 22;
  w.rule(y + 10);

  w.text("Billed to", 40, y - 6, { size: 9, bold: true, color: MUTED });
  y = w.para(order.billing.name, 40, y - 20, 300, { bold: true });
  y = w.para(order.billing.address, 40, y, 300, { size: 9 });
  if (order.billing.gstin) { w.text(`GSTIN ${order.billing.gstin}`, 40, y, { size: 9 }); y -= 13; }
  w.text(`Place of supply: ${stateName(order.billing.stateCode)} (${order.billing.stateCode})`, 40, y, { size: 9 });
  y -= 26;

  const cols: readonly { h: string; k: keyof GstSplit }[] = !registered ? []
    : same ? [{ h: "Taxable", k: "taxablePaise" }, { h: "CGST", k: "cgstPaise" }, { h: "SGST", k: "sgstPaise" }]
    : [{ h: "Taxable", k: "taxablePaise" }, { h: "IGST", k: "igstPaise" }];
  const xs = !registered ? [right] : same ? [330, 395, 455, right] : [360, 450, right];
  w.text("Description", 40, y, { size: 9, bold: true });
  w.text("SAC", 260, y, { size: 9, bold: true });
  cols.forEach((c, i) => w.text(c.h, xs[i], y, { size: 9, bold: true, align: "right" }));
  w.text("Total", right, y, { size: 9, bold: true, align: "right" });
  w.rule(y - 6);
  y -= 20;
  for (const l of lines) {
    w.text(l.title, 40, y, { size: 9, maxWidth: 210 });
    w.text(seller.sac, 260, y, { size: 9 });
    cols.forEach((c, i) => w.text(money(l.gst[c.k]), xs[i], y, { size: 9, align: "right" }));
    w.text(money(l.totalPaise), right, y, { size: 9, align: "right" });
    const rate = l.rateBp / 100;
    if (registered) w.text(same ? `CGST ${rate / 2}% + SGST ${rate / 2}%` : `IGST ${rate}%`, 40, y - 11, { size: 7, color: MUTED });
    y -= 26;
  }
  w.rule(y + 12);
  const sum = sumGst(lines.map((l) => l.gst));
  const grand = lines.reduce((s, l) => s + l.totalPaise, 0);
  w.text(`${invoice ? "Total" : "Total credited"}${registered ? " (GST included)" : ""}`, 40, y - 2, { size: 10, bold: true });
  cols.forEach((c, i) => w.text(money(sum[c.k]), xs[i], y - 2, { size: 9, bold: true, align: "right" }));
  w.text(money(grand), right, y - 2, { size: 10, bold: true, align: "right" });
  y -= 30;
  for (const n of registered ? notes : [...notes, "The supplier is not registered under GST, so no GST is charged."]) y = w.para(n, 40, y, A4[0] - 80, { size: 9, color: MUTED }) - 4;
  w.para("This is a computer-generated document and needs no signature.", 40, 60, A4[0] - 80, { size: 8, color: MUTED });
  return Buffer.from(await doc.save());
}

/** The lines and GST split printed on an invoice or credit note. */
export const invoiceLines = (items: OrderDto["items"], same: boolean): Line[] => items.map((i) => ({ title: i.title, totalPaise: i.totalPaise, rateBp: i.gstRateBp, gst: gstSplit(i.totalPaise, i.gstRateBp, same) }));

/** The learner's own invoice, or any invoice for finance staff. */
export async function invoicePdf(db: Db, viewer: { id: string; permissions: Set<string> }, orderId: string) {
  const order = await orderFor(db, orderId, viewer.permissions.has("order.view") ? undefined : viewer.id);
  if (!order.invoiceNo || !order.seller) throw new AppError("no_invoice", "This order has no invoice.", 404);
  const same = order.billing.stateCode === order.seller.stateCode;
  const notes = [order.discountPaise > 0 ? `Coupon ${order.couponCode ?? ""}: a discount of ${money(order.discountPaise)} is already applied above.` : "", `Paid by ${order.method ?? "online payment"}${order.paymentRef ? `, reference ${order.paymentRef}` : ""}.`].filter(Boolean);
  return { filename: `${order.invoiceNo.replaceAll("/", "-")}.pdf`, data: await taxDocument("Tax invoice", order, order.invoiceNo, order.paidAt ?? order.createdAt, invoiceLines(order.items, same), notes) };
}

/** A credit note for an approved refund (FR-REF-05): only the refunded lines, with the same GST split as the invoice. */
export async function creditNotePdf(db: Db, viewer: { id: string; permissions: Set<string> }, refundId: string) {
  const [r] = await db.select().from(t.refunds).where(and(eq(t.refunds.id, refundId), viewer.permissions.has("order.view") ? undefined : eq(t.refunds.userId, viewer.id))).limit(1);
  if (!r?.creditNoteNo) throw new AppError("not_found", "Credit note not found.", 404);
  const order = await orderFor(db, r.orderId);
  if (!order.seller) throw new AppError("not_found", "Credit note not found.", 404);
  const same = order.billing.stateCode === order.seller.stateCode;
  const items = order.items.filter((i) => r.itemIds.includes(`${i.type}:${i.id}`));
  return { filename: `${r.creditNoteNo.replaceAll("/", "-")}.pdf`, data: await taxDocument("Credit note", order, r.creditNoteNo, r.decidedAt ?? r.createdAt, invoiceLines(items, same), [`Reason: ${r.reason}`, "The amount goes back to the original payment method in 5 to 7 working days."]) };
}

/** The certificate as a PDF (FR-CERT-02), for its holder. A revoked certificate is not issued as a document. */
export async function certificatePdf(db: Db, userId: string, certificateId: string, appUrl: string) {
  const [c] = await db.select().from(t.certificates).where(and(eq(t.certificates.id, certificateId), eq(t.certificates.userId, userId))).limit(1);
  if (!c) throw new AppError("not_found", "Certificate not found.", 404);
  if (c.status !== "valid") throw new AppError("revoked", "This certificate was revoked.", 409);
  const { certificate: sign, branding } = await siteSettings(db);
  const size: [number, number] = [A4[1], A4[0]];
  const { doc, w } = await newDoc(`Certificate ${c.certificateNo}`, size);
  const [W, H] = size;
  w.page.drawRectangle({ x: 24, y: 24, width: W - 48, height: H - 48, borderColor: rgb(0.16, 0.33, 0.55), borderWidth: 2 });
  w.page.drawRectangle({ x: 32, y: 32, width: W - 64, height: H - 64, borderColor: LINE, borderWidth: 0.8 });
  w.text(branding.name, W / 2, H - 92, { size: 14, bold: true, align: "center", color: rgb(0.16, 0.33, 0.55) });
  w.text(c.type === "learning_path" ? "Learning path certificate" : "Certificate of completion", W / 2, H - 140, { size: 28, bold: true, align: "center" });
  w.text("This certifies that", W / 2, H - 186, { size: 12, align: "center", color: MUTED });
  w.text(c.recipientName, W / 2, H - 226, { size: 26, bold: true, align: "center", maxWidth: W - 160 });
  w.text(c.type === "learning_path" ? "has completed every course in" : "has successfully completed", W / 2, H - 262, { size: 12, align: "center", color: MUTED });
  w.text(c.title, W / 2, H - 296, { size: 18, bold: true, align: "center", maxWidth: W - 160 });
  w.text(`${Number(c.hours)} hours of learning · issued ${ist(c.issuedAt)}`.replace("·", "-"), W / 2, H - 324, { size: 11, align: "center", color: MUTED });
  w.page.drawLine({ start: { x: 90, y: 118 }, end: { x: 290, y: 118 }, thickness: 0.8, color: INK });
  w.text(sign.signatory, 90, 102, { size: 11, bold: true });
  w.text(sign.signatoryTitle, 90, 88, { size: 9, color: MUTED });
  w.text(`Certificate no ${c.certificateNo}`, W - 90, 118, { size: 10, bold: true, align: "right" });
  w.text(`Check it at ${appUrl.replace(/\/$/, "")}/verify/${encodeURIComponent(c.certificateNo)}`, W - 90, 102, { size: 9, align: "right", color: MUTED });
  return { filename: `${c.certificateNo}.pdf`, data: Buffer.from(await doc.save()) };
}
