import Link from "next/link";
import { getGallery } from "@/lib/store";

/** Home-page strip: an endless slow-moving row of customer photos linking to the full gallery. Renders nothing until a photo is published. */
export async function CelebrationStrip({ market }: { market: string }) {
  const photos = (await getGallery()).slice(0, 14);
  if (!photos.length) return null;
  const row = photos.length < 6 ? [...photos, ...photos, ...photos] : photos; // enough width to loop
  return (
    <section className="th-sec cw-strip">
      <h2 className="th-title"><span>Celebrations </span><span className="acc">at home</span></h2>
      <p className="th-lead">Real families, welcoming their UtsavVibe idols.</p>
      <div className="cw-track" aria-label="Customer celebration photos">
        <div className="cw-run">
          {[...row, ...row].map((p, i) => (
            <Link key={`${p.id}-${i}`} href={`/${market}/celebrations`} className="cw-chip" aria-hidden={i >= row.length} tabIndex={i >= row.length ? -1 : 0}>
              <img src={p.thumb || p.image} alt={i < row.length ? p.caption || `${p.name || "Customer"} celebrating` : ""} width={240} height={300} loading="lazy" />
              {p.name && <span>{p.name}</span>}
            </Link>
          ))}
        </div>
      </div>
      <Link className="tbtn" href={`/${market}/celebrations`}>See all celebrations</Link>
    </section>
  );
}
