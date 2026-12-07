"use client";

import { useEffect, useRef, useState } from "react";
import { Share } from "../Icons";

type Feedback = { kind: "copied" } | { kind: "manual"; url: string };

export function ProductShare({ title, variantIds, initialVariantId }: {
  title: string;
  variantIds: string[];
  initialVariantId?: string;
}) {
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const manualInput = useRef<HTMLInputElement>(null);
  const pending = useRef(false);

  useEffect(() => {
    if (feedback?.kind === "manual" && manualInput.current) {
      manualInput.current.focus();
      manualInput.current.select();
    }
  }, [feedback]);

  async function share() {
    if (pending.current) return;
    pending.current = true;
    setFeedback(null);

    const current = new URL(window.location.href);
    const selected = current.searchParams.get("variant");
    const variant = selected && variantIds.includes(selected) ? selected : initialVariantId;
    const url = new URL(current.pathname, current.origin);
    if (variant && variantIds.length > 1) url.searchParams.set("variant", variant);

    try {
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title, url: url.href });
          return;
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") return;
        }
      }

      try {
        await navigator.clipboard.writeText(url.href);
        setFeedback({ kind: "copied" });
      } catch {
        setFeedback({ kind: "manual", url: url.href });
      }
    } finally {
      pending.current = false;
    }
  }

  return (
    <div className="pdp-share">
      <button type="button" className="pdp-share-btn" onClick={() => void share()}>
        <Share /> Share
      </button>
      <span className="pdp-share-status" role="status">{feedback?.kind === "copied" ? "Link copied" : ""}</span>
      {feedback?.kind === "manual" && (
        <label className="pdp-share-link">
          Copy product link
          <input ref={manualInput} value={feedback.url} readOnly />
        </label>
      )}
    </div>
  );
}
