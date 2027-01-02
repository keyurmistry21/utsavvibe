"use client";
import { useEffect, useRef, useState } from "react";

type Market = {code:string; countries:string[]; name:string};
const preference = "uv_local_vpn";

export default function LocalMarket({ markets, saved }: { markets:Market[]; saved?:string }) {
  const [settings,setSettings] = useState(false);
  const [busy,setBusy] = useState(false);
  const started = useRef(false);
  function open(code:string) {
    location.replace("/"+code.toLowerCase()+location.search+location.hash);
  }
  function fallback(){ open(saved || markets.find(m=>m.code==="UK")?.code || markets[0]?.code || "uk"); }
  async function detect(){
    setBusy(true);

    try {
      const response = await fetch("https://api.ipify.org?format=json", {
        credentials:"omit",referrerPolicy:"no-referrer",cache:"no-store",signal:AbortSignal.timeout(7000)
      });
      if(!response.ok) throw Error();
      const {ip} = await response.json();
      const result = await fetch("/api/store/local-country",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ip}),
        signal:AbortSignal.timeout(5000)
      });
      if(!result.ok) throw Error();
      const {country} = await result.json();
      const market = markets.find(m=>m.countries.includes(country));
      if(market) return open(market.code);
    } catch {
      // Continue to the normal market if either lookup is unavailable.
    }
    fallback();
  }
  useEffect(()=>{
    if(started.current) return;
    started.current=true;
    if(new URLSearchParams(location.search).has("vpnSettings")) {
      setSettings(true);
      return;
    }
    if(sessionStorage.getItem(preference)==="off") fallback();
    else void detect();
  },[]);
  if(!settings) return null;
  return <main style={{maxWidth:520,margin:"12vh auto",padding:28,fontFamily:"system-ui",lineHeight:1.6}}>
    <small>UTSAVVIBE - LOCAL DEVELOPMENT</small>
    <h1>Test your VPN market</h1>
    <p>Localhost cannot see your VPN address. Automatic detection contacts api.ipify.org on each visit to the root URL in this tab. The service sees your public IP. This store checks its country locally and ignores saved markets during the test.</p>

    <button className="primary" disabled={busy} onClick={()=>{sessionStorage.setItem(preference,"on");void detect();}}>Enable VPN detection</button>{" "}
    <button disabled={busy} onClick={()=>{sessionStorage.setItem(preference,"off");location.replace("/");}}>Use normal routing</button>
    <p>Or open a market directly</p>
    {markets.map(m=><a key={m.code} style={{marginRight:16}} href={"/"+m.code.toLowerCase()}>{m.name}</a>)}
  </main>;
}

