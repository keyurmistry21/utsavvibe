import Link from "next/link";
import type { SearchGroup } from "@/lib/storeSearch";

export function SearchGroups({ groups, onNavigate }: { groups: SearchGroup[]; onNavigate?: () => void }) {
  return groups.map(({ name, results }) => (
    <section className="sf-search-result-group" key={name}>
      <h2>{name}</h2>
      <ul>
        {results.map(({ href, title }) => (
          <li key={href}><Link href={href} onClick={onNavigate} prefetch={false}>{title}</Link></li>
        ))}
      </ul>
    </section>
  ));
}
