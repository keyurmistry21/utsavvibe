"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "../Icons";

export function ProductBackLink({ market }: { market: string }) {
  const router = useRouter();
  const marketPath = `/${market.toLowerCase()}`;

  return (
    <Link href={`${marketPath}#shop`} className="pdx-back" onNavigate={(event) => {
      const current = new URL(window.location.href);
      const isMarketPage = (url: URL) => url.origin === current.origin &&
        (url.pathname === marketPath || url.pathname.startsWith(`${marketPath}/`));

      const navigation = window.navigation;
      if (navigation?.currentEntry) {
        const { index } = navigation.currentEntry;
        const entries = navigation.entries();
        for (let previous = index - 1; previous >= 0; previous--) {
          const href = entries[previous]?.url;
          if (!href) break;
          const url = new URL(href);
          if (url.pathname === current.pathname) continue;
          if (isMarketPage(url)) {
            event.preventDefault();
            window.history.go(previous - index);
          }
          break;
        }
      } else if (document.referrer) {
        const referrer = new URL(document.referrer);
        if (isMarketPage(referrer) && referrer.pathname !== current.pathname) {
          event.preventDefault();
          router.replace(referrer.pathname + referrer.search + referrer.hash);
        }
      }
    }}>
      <ArrowLeft /> Back
    </Link>
  );
}
