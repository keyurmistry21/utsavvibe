import type { CSSProperties } from "react";
import type { FestivalSection } from "@/lib/festivalPages";

export function StoreAssurances({ section, className, style }: {
  section: Extract<FestivalSection, { kind: "assurances" }>;
  className: string;
  style: CSSProperties;
}) {
  const badges = section.items.filter(({ image }) => image.src);
  if (!badges.length) return null;
  return (
    <section className="store-assurances" aria-label={section.title}>
      <ul className={className} style={style}>
        {badges.map(({ id, image }) => <li key={id}><img {...image} loading="lazy" /></li>)}
      </ul>
    </section>
  );
}
