import MarketHome from "../MarketHome";
import Unwrap from "./Unwrap";
import Atlas from "./Atlas";
import Lotus from "./Lotus";
import Journey from "./Journey";

export const metadata = { robots: { index: false } };

export default function Preview({ params }: { params: Promise<{ market: string }> }) {
  return <Journey><MarketHome params={params} locations={<><Atlas /><Lotus /></>} afterHero={<Unwrap />} /></Journey>;
}
