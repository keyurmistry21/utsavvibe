import { cookies } from "next/headers";
import type { Access } from "../../../../../shared/customerAccess";

export default async function Denied({params}:{params:Promise<{market:string}>}){
  const {market} = await params;
  const token = (await cookies()).get("uv_cust")?.value ?? "";
  const res = await fetch((process.env.BACKEND_URL ?? "http://localhost:4000")+"/api/store/access",{
    cache:"no-store",headers:{cookie:"uv_cust="+encodeURIComponent(token)}
  });
  const access:Access = await res.json();
  return <section className="card" style={{maxWidth:520,margin:"64px auto",padding:32}}>
    <h1>Access denied</h1><p>{access.message}</p>
    {!access.member && <a className="primary" href={"/"+market+"/account"}>Sign in</a>}
    {access.blocked && <form action="/api/store/account/logout" method="post"><button>Sign out</button></form>}
  </section>;
}
