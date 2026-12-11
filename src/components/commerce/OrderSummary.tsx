import Link from "next/link";

import { CoverArt } from "~/components/catalogue/Cards";
import { formatPaise } from "~/lib/format";
import { gstSplit, sumGst, type PricedLine } from "~/lib/pricing";

/** Priced lines with a GST breakdown. Without a buyer state the tax is shown as one included amount. */
export function OrderSummary({
  lines, subtotalPaise, discountPaise, totalPaise, couponCode, buyerStateCode, sellerStateCode, onRemove,
}: {
  lines: PricedLine[];
  subtotalPaise: number;
  discountPaise: number;
  totalPaise: number;
  couponCode?: string;
  buyerStateCode?: string;
  sellerStateCode: string;
  onRemove?: (line: PricedLine) => void;
}) {
  const same = buyerStateCode ? buyerStateCode === sellerStateCode : true;
  const gst = sumGst(lines.map((l) => gstSplit(l.totalPaise, l.gstRateBp, same)));
  const tax = gst.cgstPaise + gst.sgstPaise + gst.igstPaise;
  // Lines at 0% mean the seller is not registered for GST: no tax breakdown, just say so.
  const noGst = lines.length > 0 && lines.every((l) => !l.gstRateBp);
  return (
    <div>
      <ul className="divide-y divide-neutral-200">
        {lines.map((l) => (
          <li key={l.key} className="flex gap-3 py-3">
            {l.hue !== undefined && <CoverArt hue={l.hue} className="hidden w-24 shrink-0 sm:flex" />}
            <div className="min-w-0 flex-1">
              <Link href={l.href} className="font-medium underline">{l.title}</Link>
              <p className="text-sm text-muted">{l.subtitle}</p>
              {onRemove && <button type="button" className="mt-1 min-h-tap text-sm underline" onClick={() => onRemove(l)}>Remove<span className="sr-only">: {l.title}</span></button>}
            </div>
            <p className="text-right">
              {l.discountPaise > 0 && <s className="block text-sm text-muted"><span className="sr-only">Before discount </span>{formatPaise(l.unitPaise)}</s>}
              <span className="font-semibold">{l.totalPaise === 0 ? "Free" : formatPaise(l.totalPaise)}</span>
            </p>
          </li>
        ))}
      </ul>
      <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t border-neutral-200 pt-3 text-sm">
        <dt>Subtotal</dt><dd className="text-right">{formatPaise(subtotalPaise)}</dd>
        {discountPaise > 0 && <><dt className="text-success">Coupon {couponCode}</dt><dd className="text-right text-success">−{formatPaise(discountPaise)}</dd></>}
        <dt className="font-semibold">Total</dt><dd className="text-right text-lg font-semibold">{formatPaise(totalPaise)}</dd>
        {totalPaise > 0 && noGst && <><dt className="text-muted">GST</dt><dd className="text-right text-muted">Not charged</dd></>}
        {totalPaise > 0 && !noGst && (
          <>
            <dt className="text-muted">Taxable value</dt><dd className="text-right text-muted">{formatPaise(gst.taxablePaise)}</dd>
            {buyerStateCode && same ? (
              <><dt className="text-muted">CGST 9%</dt><dd className="text-right text-muted">{formatPaise(gst.cgstPaise)}</dd><dt className="text-muted">SGST 9%</dt><dd className="text-right text-muted">{formatPaise(gst.sgstPaise)}</dd></>
            ) : buyerStateCode ? (
              <><dt className="text-muted">IGST 18%</dt><dd className="text-right text-muted">{formatPaise(gst.igstPaise)}</dd></>
            ) : (
              <><dt className="text-muted">GST 18% (included)</dt><dd className="text-right text-muted">{formatPaise(tax)}</dd></>
            )}
          </>
        )}
      </dl>
    </div>
  );
}
