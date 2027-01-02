import { AccessProvider } from "@/components/store/Access";
import { popupContent } from "@/lib/opening";
import Link from "next/link";
import { Mukta } from "next/font/google";
import localFont from "next/font/local";
import "../theme.css";
import "../storefront-appearance.css";
import { storefrontAppearanceProps } from "@/lib/storefrontAppearance";
import { brand, defaultStorefrontLogos } from "@/lib/brand";
import { notFound } from "next/navigation";
import { getMarkets, getPolicyLinks, getSite, getStorefrontAppearance, menuHref } from "@/lib/store";
import { CartProvider } from "@/components/store/cart";
import { FooterAbout } from "@/components/store/FooterAbout";
import { FooterContact } from "@/components/store/FooterContact";
import { Header } from "@/components/store/Header";
import { WishlistProvider } from "@/components/store/wishlistContext";
import { SitePopup } from "@/components/store/SitePopup";
import { SoldBadgeProvider } from "@/components/store/SoldBadge";
import { Tracker } from "@/components/store/Tracker";
import { ConsentBanner, CookieSettingsLink } from "@/components/store/ConsentBanner";

const body = Mukta({ subsets: ["latin"], weight: ["300", "400", "500", "600", "700"], variable: "--f-body", display: "swap" });
const display = localFont({ src: "../../../public/theme/fonts/Qasira.ttf", weight: "400", variable: "--f-display", display: "swap" });

export async function generateMetadata() {
  const site = await getSite();
  return { icons: { icon: site.favicon || defaultStorefrontLogos.favicon } };
}

export default async function MarketLayout({ children, params }: { children: React.ReactNode; params: Promise<{ market: string }> }) {
  const { market } = await params;
  const code = market.toLowerCase();
  const [markets, site, policies, appearance] = await Promise.all([getMarkets(), getSite(), getPolicyLinks(), getStorefrontAppearance()]);
  const current = markets.find((m) => m.code.toLowerCase() === code);
  if (!current) notFound();
  const popup = popupContent(site.popup, code);

  return (
    <AccessProvider key={code} market={code}><CartProvider key={code} market={code}>
      <WishlistProvider>
      <SoldBadgeProvider badge={site.soldBadge}>
      <Tracker />
      <ConsentBanner />
      <div className={`store sf theme ${body.variable} ${display.variable}`} {...storefrontAppearanceProps(appearance)}>
        <div className="announce">{site.announcement || <>Free shipping on orders over {current.shippingRates[0]?.freeOverAmount != null ? new Intl.NumberFormat("en", { style: "currency", currency: current.currency, maximumFractionDigits: 0 }).format(current.shippingRates[0].freeOverAmount / 100) : "—"} · Shipping to {current.name}</>}</div>
        <Header
          code={code}
          name={site.storeName}
          logo={site.headerLogo || defaultStorefrontLogos.headerLogo}
          items={site.headerMenu.map((m) => ({ label: m.label, href: menuHref(code, m.url), children: m.children?.map((c) => ({ label: c.label, href: menuHref(code, c.url) })) }))}
          markets={markets.map((m) => ({ id: m.id, code: m.code, name: m.name, currency: m.currency, on: m.id === current.id }))}
          current={{ code: current.code, currency: current.currency }}
        />
        <main className="sf-main">{children}</main>
        <footer className="sf-foot">
          <div className="foot-grid">
            <FooterAbout logo={site.footerLogo || defaultStorefrontLogos.footerLogo} storeName={site.storeName} content={site.footerContent} />
            <div>
              <h4>Quick Links</h4>
              <ul className="sf-footnav">
                {site.footerMenu.map((m, i) => <li key={`m${i}`}><Link href={menuHref(code, m.url)}>{m.label}</Link></li>)}
                <li><Link href={`/${code}/track-order`}>Track your order</Link></li>
                <li><Link href={`/${code}/book-appointment`}>Book a pickup appointment</Link></li>
                {policies.map((p) => <li key={p.key}><Link href={`/${code}/policies/${p.key}`}>{p.title}</Link></li>)}
              </ul>
            </div>
            <FooterContact content={site.footerContent} />
          </div>
          <div className="foot-base">
            <div>{brand.copyright}</div>
            <div>Copyright © {new Date().getFullYear()} {site.storeName}. All rights reserved. · <CookieSettingsLink /> · Secure payments by Stripe · {current.taxInclusive ? "Prices include tax" : "Tax added at checkout"}</div>
          </div>
        </footer>
        {popup && <SitePopup key={JSON.stringify([code, popup])} market={code} name={current.name} {...popup} />}
      </div>
      </SoldBadgeProvider>
      </WishlistProvider>
    </CartProvider></AccessProvider>
  );
}
