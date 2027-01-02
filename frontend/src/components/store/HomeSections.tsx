import Link from "next/link";
import { brand, celebrate, family, heroSlides, prebook, showcases, why } from "@/lib/brand";
import type { StoreFaq } from "@/lib/store";
import { HeroSlider } from "./HeroSlider";
import type { HomeContent } from "@/lib/store";

// store paths get the market in front; full addresses stay as they are
const to = (market: string, href: string) => (href.startsWith("/") ? `/${market}${href}` : href || `/${market}`);

const Heading = ({ parts, accent = 0, tag: Tag = "h2" }: { parts: string[]; accent?: number; tag?: "h1" | "h2" }) => (
  <Tag className="th-title">{parts.map((p, i) => <span key={i} className={i === accent ? "acc" : ""}>{p} </span>)}</Tag>
);

export function Hero({ market, home }: { market: string; home?: HomeContent }) {
  // slides edited in Online Store → Preferences → Home page win; none saved = the built-in ones
  const slides = home?.slides.length
    ? home.slides.map((x) => ({ image: x.image, alt: x.alt, sub: x.sub, title: [x.title1, x.title2] as [string, string], text: x.text, button: x.button, href: to(market, x.href) }))
    : heroSlides.map((x) => ({ ...x, href: `/${market}${x.href}` }));
  return <HeroSlider slides={slides} phone={brand.phone} phoneHref={brand.phoneHref} />;
}

export function PreBook({ market, locations }: { market: string; locations?: React.ReactNode }) {
  return (
    <section className="th-sec th-prebook">
      <Heading parts={prebook.title} />
      <p className="th-lead">{prebook.text}</p>
      {locations ?? <div className="th-addr">
        {brand.addresses.map((a, i) => (
          <div key={i} className="th-addr-card">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 00-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 00-7-7zm0 9.5A2.5 2.5 0 1112 6a2.5 2.5 0 010 5.5z" /></svg>
            <p>{a.lines.join(" ")}</p>
            {a.note && <p className="small">{a.note}</p>}
          </div>
        ))}
      </div>}
      <div className="th-cards2">
        {prebook.cards.map((c) => (
          <Link key={c.title} className="th-card2" href={`/${market}${c.href}`}>
            <img src={c.image} alt="" width={350} height={260} loading="lazy" />
            <div className="th-card2-copy">
              <h3>{c.title}</h3>
              <p>{c.text}</p>
            </div>
            <span className="th-ribbon"><span>{c.button}</span></span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Why() {
  return (
    <section className="th-sec th-why">
      <h2 className="th-title"><span>{why.title[0]} </span><span className="acc">{why.title[1]} </span><span>{why.title[2]}</span></h2>
      <p className="th-lead strong">{why.sub}</p>
      <p className="th-lead">{why.text}</p>
      <div className="th-why-grid">
        {why.items.map((i) => (
          <div key={i.title} className="th-bevel th-why-card">
            <img src={i.image} alt="" width={100} height={100} loading="lazy" />
            <h3>{i.title}</h3>
            <p>{i.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

export function Showcases({ market, home }: { market: string; home?: HomeContent }) {
  const list = home?.showcases.length
    ? home.showcases.map((x) => ({ reverse: x.reverse, tint: x.tint, small: x.small, title: [x.title1, x.title2] as [string, string], text: x.text, button: x.button, href: x.href, images: x.images }))
    : showcases.map((x) => ({ ...x, images: x.images.map((image) => ({ image, href: "" })) }));
  return (
    <>
      {list.map((s, k) => {
        // each picture can link to its own product; without a link it is a plain picture
        const pic = (n: number, cls: string, size: number) => {
          const im = s.images[n];
          if (!im?.image) return null;
          const img = <img className={cls} src={im.image} alt="" width={size} height={size} loading="lazy" />;
          return im.href ? <Link href={to(market, im.href)} className="th-pic">{img}</Link> : img;
        };
        return (
          <section key={k} data-collection={s.href} className={`th-show ${s.tint ? "tint" : ""} ${s.reverse ? "rev" : ""}`}>
            <div className="th-show-in">
              <div className="th-show-imgs">
                {pic(0, "big th-bevel", 500)}
                <div className="small">{pic(1, "th-bevel", 250)}{pic(2, "th-bevel", 250)}</div>
              </div>
              <div className="th-show-copy">
                <p className="th-sub">{s.small}</p>
                <h2 className="th-title"><span className="acc">{s.title[0]} </span><span>{s.title[1]}</span></h2>
                <p className="th-text">{s.text}</p>
                {s.button && <Link className="tbtn" href={to(market, s.href)}>{s.button}</Link>}
              </div>
            </div>
          </section>
        );
      })}
    </>
  );
}

export function Family() {
  return (
    <section className="th-sec th-family" aria-labelledby="home-family-title">
      <div className="th-family-inner">
        <img className="th-family-icon th-family-icon-left" src="/theme/instagram-icon.png" alt="" width={146} height={147} loading="lazy" />
        <img className="th-family-icon th-family-icon-small" src="/theme/instagram-icon.png" alt="" width={146} height={147} loading="lazy" />
        <img className="th-family-icon th-family-icon-right" src="/theme/instagram-icon.png" alt="" width={146} height={147} loading="lazy" />
        <h2 className="th-title" id="home-family-title">{family.title[0]} <span className="acc">{family.title[1]}</span></h2>
        <p className="th-lead">{family.text}</p>
        <div className="th-family-gallery">
          <img src="/theme/ganesha-family-image.webp" alt="Ganesha idol dressed in orange and white" width={2000} height={2000} loading="lazy" />
          <img src="/theme/family-ganesha-collection.webp" alt="Three colorful Ganesha idols" width={900} height={793} loading="lazy" />
          <img src="/theme/couple_rakhi-3.webp" alt="Coordinated rakhi pairs with green and red threads" width={500} height={500} loading="lazy" />
          <img src="/theme/singalrakhi-5.webp" alt="Beaded rakhis displayed in rows" width={1000} height={1000} loading="lazy" />
          <img src="/theme/family-blue-ganesha.webp" alt="Small Ganesha idol dressed in blue" width={500} height={500} loading="lazy" />
          <img src="/theme/family-rakhi-collection.webp" alt="Rakhi Collection featuring couple, evil eye, and rudraksha rakhis" width={960} height={960} loading="lazy" />
        </div>
        <a className="tbtn" href={brand.instagram} target="_blank" rel="noreferrer noopener">{family.button}</a>
      </div>
    </section>
  );
}

export function Celebrate({ market }: { market: string }) {
  return (
    <section className="th-sec th-celebrate">
      <h2 className="th-title">{celebrate.title}</h2>
      <p className="th-lead">{celebrate.text}</p>
      <Link className="tbtn" href={`/${market}${celebrate.href}`}>{celebrate.button}</Link>
    </section>
  );
}

type FaqImage = { src: string; alt: string; width: number; height: number };

export const ganeshaFaqImage: FaqImage = {
  src: "/theme/ganesha-faq.webp",
  alt: "Ganesh murti framed by a floral mandap",
  width: 700,
  height: 619,
};

export function Faq({ group, image }: { group: StoreFaq; image?: FaqImage }) {
  return (
    <section className="th-faq">
      <div className={image ? "th-faq-in th-faq-with-image" : "th-faq-in"}>
        <div className="th-faq-copy">
          <h2 className="th-title"><span className="acc">Frequently </span><span>Asked Questions</span></h2>
          <p className="th-lead left">Everything you need to know about ordering from Utsav Vibe</p>
          <div className="th-faq-list">
            {group.items.map((f, i) => (
              <details key={i} id={group.id ? "faq-" + group.id + "-" + (i + 1) : undefined} className="th-bevel" name="storefront-faq" open={i === 0}>
                <summary>{f.q}</summary>
                {f.format === "html"
                  ? <div className="faq-answer" dangerouslySetInnerHTML={{ __html: f.a }} />
                  : <p style={{ whiteSpace: "pre-line" }}>{f.a}</p>}
              </details>
            ))}
          </div>
        </div>
        {image && <img className="th-faq-image" {...image} loading="lazy" />}
      </div>
    </section>
  );
}
