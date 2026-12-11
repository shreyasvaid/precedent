"use client";

import { useActionState } from "react";
import { importApprovedCopy, type ImportState } from "@/app/actions";
import { CHANNEL_LABELS, CHANNELS, PRODUCT_LABELS, PRODUCTS } from "@/config/products";
import { button, input } from "./ui";

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importApprovedCopy, undefined);
  const v = state?.values ?? {};
  return (
    <form action={action} className="space-y-3" key={JSON.stringify(v)}>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-sm font-medium text-slate-800">
          Product
          <select name="product" className={input} defaultValue={v.product ?? ""} required>
            <option value="" disabled>Choose…</option>
            {PRODUCTS.map((p) => (
              <option key={p} value={p}>{PRODUCT_LABELS[p]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-800">
          Channel
          <select name="channel" className={input} defaultValue={v.channel ?? ""} required>
            <option value="" disabled>Choose…</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-800">
          Where the approval is recorded
          <input name="note" className={input} placeholder="Excel tracker, rows 101-118" maxLength={200} defaultValue={v.note} required />
        </label>
      </div>
      <label className="block text-sm font-medium text-slate-800">
        Approved copy
        <textarea name="text" rows={5} className={input} placeholder="Paste copy compliance already approved, one or more ads." defaultValue={v.text} required />
      </label>
      <button className={button.secondary} disabled={pending}>
        {pending ? "Importing…" : "Check and import"}
      </button>
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      {state?.imported !== undefined && (
        <div role="status" className="rounded-md bg-slate-50 p-3 text-sm text-slate-700">
          <p className="font-medium">
            Imported {state.imported} sentence{state.imported === 1 ? "" : "s"}.
            {state.skipped?.length ? ` Skipped ${state.skipped.length}:` : ""}
          </p>
          {state.skipped && state.skipped.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs">
              {state.skipped.map((s, i) => (
                <li key={i}>
                  &ldquo;{s.text}&rdquo;: {s.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
