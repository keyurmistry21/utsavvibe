"use client";

import { useEffect, useState } from "react";
import { FaqGroups } from "@/components/admin/FaqGroups";
import { TestimonialGroups } from "@/components/admin/TestimonialGroups";

type Tab = "faq" | "testimonials";
const tabs: { id: Tab; label: string; note: string; icon: string }[] = [
  { id: "faq", label: "FAQ", note: "Questions and answers shoppers see", icon: "M9.1 9a3 3 0 115.8 1c-.7 1.3-2.4 1.7-2.4 3M12 17h.01M12 22a10 10 0 100-20 10 10 0 000 20z" },
  { id: "testimonials", label: "Testimonials", note: "What happy customers say", icon: "M7 8h10M7 12h6M21 12a9 9 0 01-13.4 7.8L3 21l1.3-4.4A9 9 0 1121 12z" },
];

export default function Page() {
  const [tab, setTab] = useState<Tab>("faq");
  useEffect(() => { if (new URLSearchParams(location.search).get("tab") === "testimonials") setTab("testimonials"); }, []);
  const pick = (t: Tab) => { setTab(t); history.replaceState(null, "", `/admin/online-store/sections?tab=${t}`); };
  return (
    <>
      <div className="ps-hero">
        <div>
          <h2>Page sections</h2>
          <p>Reusable blocks you drop into any page with a shortcode. Pick a block, build its groups, copy the shortcode.</p>
        </div>
        <div className="ps-tabs" role="tablist" aria-label="Section type">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" id={`ps-tab-${t.id}`} aria-selected={tab === t.id} aria-controls="ps-panel" className={tab === t.id ? "on" : ""} onClick={() => pick(t.id)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={t.icon} /></svg>
              <span><b>{t.label}</b><small>{t.note}</small></span>
            </button>
          ))}
        </div>
      </div>
      <div id="ps-panel" role="tabpanel" aria-labelledby={`ps-tab-${tab}`}>
        {tab === "faq" ? <FaqGroups /> : <TestimonialGroups />}
      </div>
    </>
  );
}
