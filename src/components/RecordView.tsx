"use client";
// Records that a page was actually seen (inbox read, feedback badge cleared,
// review opened). It runs after the page is shown in a browser, never while it
// renders: Next prefetches pages in the background, and a prefetch isn't a visit.
import { useEffect, useRef } from "react";
import { recordView, type ViewInput } from "@/app/actions";

export function RecordView(props: ViewInput) {
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    void recordView(props).catch(() => {});
    // Once per page view; the props identify that view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
