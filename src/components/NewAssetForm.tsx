"use client";

import { useActionState, useState } from "react";
import { createAndCheck, type FormState } from "@/app/actions";
import { CHANNEL_LABELS, CHANNELS, PRODUCT_LABELS, PRODUCTS } from "@/config/products";
import { button, input } from "./ui";

function FieldError({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="mt-1 text-xs text-red-700">
      {message}
    </p>
  ) : null;
}

export function NewAssetForm({ partners, maxChars, maxImageBytes }: { partners: string[] | null; maxChars: number; maxImageBytes: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(createAndCheck, undefined);
  const [sizeError, setSizeError] = useState<string | null>(null);
  const errors = state?.fieldErrors ?? {};
  // After a server-side error the form re-renders with what was typed.
  const v = state?.values ?? {};
  return (
    <form action={action} className="space-y-4" key={JSON.stringify(v)}>
      {state?.error && <p role="alert" className="rounded-md bg-red-50 p-2 text-sm text-red-800">{state.error}</p>}
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="title">Title</label>
        <input id="title" name="title" className={input} placeholder="Spring personal loan banner" maxLength={120} required defaultValue={v.title} />
        <FieldError message={errors.title} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="product">Product</label>
          <select id="product" name="product" className={input} defaultValue={v.product ?? ""} required>
            <option value="" disabled>Choose…</option>
            {PRODUCTS.map((p) => (
              <option key={p} value={p}>{PRODUCT_LABELS[p]}</option>
            ))}
          </select>
          <FieldError message={errors.product} />
        </div>
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="channel">Channel</label>
          <select id="channel" name="channel" className={input} defaultValue={v.channel ?? ""} required>
            <option value="" disabled>Choose…</option>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{CHANNEL_LABELS[c]}</option>
            ))}
          </select>
          <FieldError message={errors.channel} />
        </div>
      </div>
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="launchDate">
          Launch date <span className="font-normal text-slate-500">(optional: compliance prioritizes by it)</span>
        </label>
        <input id="launchDate" name="launchDate" type="date" className={input} defaultValue={v.launchDate} />
        <FieldError message={errors.launchDate} />
      </div>
      {partners && (
        <div>
          <label className="text-sm font-medium text-slate-800" htmlFor="affiliatePartner">Affiliate partner</label>
          <select id="affiliatePartner" name="affiliatePartner" className={input} defaultValue={v.affiliatePartner ?? ""} required>
            <option value="" disabled>Choose…</option>
            {partners.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
          <FieldError message={errors.affiliatePartner} />
        </div>
      )}
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="image">
          Creative image <span className="font-normal text-slate-500">(optional: banner or social image, PNG or JPEG, up to 1 MB)</span>
        </label>
        <input
          id="image"
          name="image"
          type="file"
          accept="image/png,image/jpeg"
          className="mt-1 block text-sm text-slate-700"
          onChange={(e) => {
            // Check the size here, before uploading: the server would reject it anyway.
            const file = e.currentTarget.files?.[0];
            if (file && file.size > maxImageBytes) {
              setSizeError(`That image is ${Math.round(file.size / 1000)} KB. Keep it under ${Math.round(maxImageBytes / 1000)} KB.`);
              e.currentTarget.value = "";
            } else setSizeError(null);
          }}
        />
        <FieldError message={sizeError ?? undefined} />
        <FieldError message={errors.image} />
      </div>
      <div>
        <label className="text-sm font-medium text-slate-800" htmlFor="content">Ad copy</label>
        <textarea
          id="content"
          name="content"
          rows={10}
          maxLength={maxChars}
          className={input}
          placeholder="Paste the full copy: headline, body, fine print and footer. With an image, you can leave this empty and the text is read from the image; you'll be able to correct it before submitting."
          defaultValue={v.content}
        />
        <FieldError message={errors.content} />
      </div>
      <button className={button.primary} disabled={pending}>
        {pending ? "Checking…" : "Run pre-flight check"}
      </button>
    </form>
  );
}
