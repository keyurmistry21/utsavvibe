import { useEffect, useState } from "react";

type Config = { fallback?: string; rules: { locationId: string | null; enabled: boolean; percent: number }[] };

export function usePrebook(market: string, location?: string, giftCard?: boolean) {
  const [config, setConfig] = useState<(Config & { market: string }) | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/store/prebook/" + encodeURIComponent(market), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (response.ok) setConfig({ ...await response.json(), market });
      }).catch(() => {});
    return () => controller.abort();
  }, [market]);
  if (giftCard || config?.market !== market) return null;
  const rule = config.rules.find(r => r.locationId === (location ?? config.fallback ?? null));
  return rule?.enabled ? rule.percent : null;
}
