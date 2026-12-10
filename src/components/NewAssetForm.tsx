"use client";

import { useActionState } from "react";
import { createAndCheck, type FormState } from "@/app/actions";
import { CHANNEL_LABELS, CHANNELS, PRODUCT_LABELS, PRODUCTS } from "@/config/products";
import { button, input } from "./ui";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="mt-1 text-xs text-red-700">{message}</p> : null;
}

export function NewAssetForm({ partners, maxChars }: { partners: string[] | null; maxChars: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createAndCheck, undefined);
  const errors = state?.fieldErrors ?? {};
  return (
    <form action={action} className="space-y-4">
      {state?.error && <p className="rounded-md bg-red-50 p-2 text-sm text-red-800">{state.error}</p>}
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="title">Title</label>
        <input id="title" name="title" className={input} placeholder="Spring personal loan banner" maxLength={120} required />
        <FieldError message={errors.title} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="product">Product</label>
          <select id="product" name="product" className={input} defaultValue="" required>
            <option value="" disabled>Choose…</option>
            {PRODUCTS.map((p) => (
              <option key={p} value={p}>{PRODUCT_LABELS[p]}</option>
            ))}
          </select>
          <FieldError message={errors.product} />
        </div>
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="channel">Channel</label>
          <select id="channel" name="channel" className={input} defaultValue="" required>
            <option value="" disabled>Choose…</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
            ))}
          </select>
          <FieldError message={errors.channel} />
        </div>
      </div>
      {partners && (
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="affiliatePartner">Affiliate partner</label>
          <select id="affiliatePartner" name="affiliatePartner" className={input} defaultValue="" required>
            <option value="" disabled>Choose…</option>
            {partners.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <FieldError message={errors.affiliatePartner} />
        </div>
      )}
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="content">Ad copy</label>
        <textarea
          id="content"
          name="content"
          rows={10}
          maxLength={maxChars}
          className={input}
          placeholder="Paste the full copy: headline, body, fine print and footer."
          required
        />
        <FieldError message={errors.content} />
      </div>
      <button className={button.primary} disabled={pending}>
        {pending ? "Checking…" : "Run pre-flight check"}
      </button>
    </form>
  );
}
