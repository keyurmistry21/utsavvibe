"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

export function useApi<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const reload = useCallback(() => {
    const id = ++requestId.current;
    api<T>(path).then((result) => {
      if (id !== requestId.current) return;
      setData(result);
      setError("");
    }).catch((e) => {
      if (id === requestId.current) setError(e.message);
    });
  }, [path]);
  useEffect(() => {
    reload();
    return () => { requestId.current++; };
  }, [reload]);
  return { data, error, reload };
}

export const TagList = ({ tags }: { tags: string[] }) => <>{tags.map((t) => <span key={t} className="chip">{t}</span>)}</>;

const tone: Record<string, string> = {
  active: "good", paid: "good", fulfilled: "good", ready_for_pickup: "good", delivered: "good",
  draft: "", open: "warn", pending: "warn", unfulfilled: "warn", on_hold: "warn", due: "warn",
  unpaid: "warn", partially_paid: "warn", partially_fulfilled: "warn", requested: "warn", in_progress: "warn", partially_refunded: "warn", expired: "bad", request_declined: "bad",
  cancelled: "bad", failed: "bad", refunded: "bad", archived: "", sent: "good", skipped: "warn",
};
export const Badge = ({ value }: { value: string }) => <span className={`badge ${tone[value] ?? ""}`}>{value.replace(/_/g, " ")}</span>;
