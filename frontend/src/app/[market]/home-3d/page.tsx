import MarketHome from "../MarketHome";
import Unwrap from "./Unwrap";
import Lotus from "./Lotus";
import Journey from "./Journey";

export const metadata = { robots: { index: false } };

export default function Preview({ params }: { params: Promise<{ market: string }> }) {
  return <Journey><MarketHome params={params} afterHero={<><Unwrap /><Lotus /></>} /></Journey>;
}
