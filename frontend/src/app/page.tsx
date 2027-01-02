import LocalMarket from "@/components/store/LocalMarket";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getMarkets } from "@/lib/store";

// Fallback if the market redirect in proxy.ts is bypassed.
// Visiting a market URL directly never changes the saved choice.
export default async function Home() {
  const want = (await cookies()).get("uv_market")?.value;
  const markets = await getMarkets().catch(() => []);
  const hit = markets.find((m) => m.code.toLowerCase() === want?.toLowerCase());
  if (process.env.NODE_ENV === "development" && (await headers()).get("x-uv-local-market")==="1") {
    return <LocalMarket saved={hit?.code} markets={markets.map(({code,name,countries})=>({code,name,countries}))} />;
  }
  redirect(`/${(hit ?? markets.find((m) => m.code === "UK") ?? markets[0])?.code.toLowerCase() ?? "uk"}`);
}
