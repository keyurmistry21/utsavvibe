import type { Metadata } from "next";
import Link from "next/link";
import { PickupBookingForm } from "@/components/store/PickupBookingForm";
import styles from "@/components/store/PickupBookingForm.module.css";

export const metadata: Metadata = {
  title: "Book a pickup appointment | UtsavVibe",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function Page({ params }: { params: Promise<{ market: string }> }) {
  const { market } = await params;
  return <article className={styles.page}>
    <p className="crumbs"><Link href={"/" + market}>Shop</Link> / Local pickup</p>
    <h1>Book a pickup appointment</h1>
    <PickupBookingForm key={market} market={market} />
  </article>;
}
