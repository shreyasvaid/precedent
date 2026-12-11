import { CHANNEL_LABELS, PRODUCT_LABELS, type Channel, type Product } from "@/config/products";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export const button = {
  primary:
    "inline-flex items-center justify-center rounded-md bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "inline-flex items-center justify-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50",
};

export const input =
  "block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 shadow-sm focus:border-teal-600 focus:outline-none focus:ring-1 focus:ring-teal-600";

const SEVERITY_STYLES = {
  blocker: "bg-red-50 text-red-800 ring-red-200",
  major: "bg-amber-50 text-amber-800 ring-amber-200",
  minor: "bg-slate-100 text-slate-700 ring-slate-200",
} as const;

export function SeverityBadge({ severity }: { severity: keyof typeof SEVERITY_STYLES }) {
  return (
    <span className={cx("rounded px-1.5 py-0.5 text-xs font-medium capitalize ring-1 ring-inset", SEVERITY_STYLES[severity])}>
      {severity}
    </span>
  );
}

const STATUS = {
  draft: { label: "Draft", style: "bg-slate-100 text-slate-700" },
  in_review: { label: "In review", style: "bg-sky-50 text-sky-800" },
  changes_requested: { label: "Changes requested", style: "bg-amber-50 text-amber-800" },
  approved: { label: "Approved", style: "bg-emerald-50 text-emerald-800" },
} as const;

export function StatusBadge({ status }: { status: keyof typeof STATUS }) {
  return <span className={cx("rounded px-1.5 py-0.5 text-xs font-medium", STATUS[status].style)}>{STATUS[status].label}</span>;
}

const RISK = {
  low: "text-slate-600",
  medium: "text-amber-700",
  high: "text-red-700",
} as const;

const RISK_TEXT = { low: "Low risk", medium: "Medium risk", high: "High risk" } as const;

export function RiskLabel({ risk }: { risk: keyof typeof RISK }) {
  return <span className={cx("text-xs font-medium", RISK[risk])}>{RISK_TEXT[risk]}</span>;
}

export function AssetMeta({ product, channel, partner }: { product: Product; channel: Channel; partner?: string | null }) {
  return (
    <span className="text-xs text-slate-500">
      {PRODUCT_LABELS[product]} · {CHANNEL_LABELS[channel]}
      {partner ? ` · via ${partner}` : ""}
    </span>
  );
}

export function timeAgo(date: Date | null | undefined): string {
  if (!date) return "—";
  const minutes = Math.round((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

const TEXT_SOURCE = {
  pasted: "Copy was pasted alongside the image. The image's own text was read and compared with it; differences are listed as findings.",
  extracted: "Text read from the image automatically. Check it against the image.",
  extracted_edited: "Text read from the image, then edited by the submitter. Check it against the image.",
} as const;

// The creative image beside its text, for image submissions.
export function CreativeImage({
  versionId,
  textSource,
  imageTextRead,
}: {
  versionId: number;
  textSource: keyof typeof TEXT_SOURCE;
  imageTextRead: boolean; // false if reading the image's text failed
}) {
  return (
    <figure className="rounded-md border border-slate-200 bg-white p-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- served by our own authorized route, not optimizable */}
      <img src={`/api/versions/${versionId}/image`} alt="Submitted creative" className="max-h-96 w-auto rounded border border-slate-100" />
      <figcaption className="mt-2 text-xs text-slate-500">
        Submitted creative. Layout, prominence and fine-print size aren&apos;t checked automatically; review them here.
        <span className="mt-1 block text-amber-800">
          {imageTextRead
            ? TEXT_SOURCE[textSource]
            : "The image's own text couldn't be read, so it wasn't compared with the copy. Check the image yourself."}
        </span>
      </figcaption>
    </figure>
  );
}
