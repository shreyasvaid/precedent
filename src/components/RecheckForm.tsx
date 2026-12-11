"use client";

import { useActionState } from "react";
import { recheck, type FormState } from "@/app/actions";
import { button, input } from "./ui";

export function RecheckForm({ assetId, content, maxChars }: { assetId: number; content: string; maxChars: number }) {
  const [state, action, pending] = useActionState<FormState, FormData>(recheck, undefined);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="assetId" value={assetId} />
      <label className="text-sm font-medium text-slate-800" htmlFor="content">Edit copy</label>
      <textarea id="content" name="content" rows={10} maxLength={maxChars} defaultValue={content} className={input} required />
      {state?.error && <p role="alert" className="text-xs text-red-700">{state.error}</p>}
      {state?.fieldErrors?.content && <p role="alert" className="text-xs text-red-700">{state.fieldErrors.content}</p>}
      <button className={button.secondary} disabled={pending}>
        {pending ? "Checking…" : "Re-run check"}
      </button>
    </form>
  );
}
