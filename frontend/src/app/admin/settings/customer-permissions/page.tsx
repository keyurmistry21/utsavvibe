"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { defaults, inherit, keys, features, type Policy, type Override } from "../../../../../../shared/customerAccess";

export default function Permissions() {
  const [customer,setCustomer] = useState<string | null>(null);
  const [policy,setPolicy] = useState(defaults);
  const [personal,setPersonal] = useState(inherit);
  const [ready,setReady] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const path = "/customer-access";
  useEffect(()=>{
    const id = new URLSearchParams(location.search).get("customer");
    setCustomer(id);
    Promise.all([api<Policy>(path), id ? api<Override>(path+"/"+encodeURIComponent(id)) : inherit])
      .then(([p,o])=>{ setPolicy(p); setPersonal(o); setReady(true); })
      .catch(e=>setError(e.message));
  },[]);
  async function save(){
    setBusy(true); setError("");
    try {
      await api(path+(customer ? "/"+encodeURIComponent(customer) : ""),{
        method:"PUT",json:customer ? personal : policy,toast:"Customer permissions saved"
      });
    } catch(e){setError((e as Error).message);} finally {setBusy(false);}
  }
  const date = personal.until ? new Date(personal.until) : null;
  const groups = ["global","guest","member"] as const;
  return <div style={{maxWidth:920,margin:"auto"}}>
    <h1>Customer permissions</h1>
    {error && <p className="error" role="alert">{error}</p>}
    {ready && <div className="card" style={{display:"grid",gap:16,padding:22}}>
      {customer ? <>
        <strong>Customer ID {customer}</strong>
        <label><input type="checkbox" checked={personal.blocked} onChange={e=>setPersonal({...personal,blocked:e.target.checked})}/> Block account and sign-in</label>
        <label className="field">End all overrides at local time (leave blank for permanent)
          <input type="datetime-local" value={date ? new Date(+date-date.getTimezoneOffset()*60000).toISOString().slice(0,16) : ""}
            onChange={e=>setPersonal({...personal,until:e.target.value ? new Date(e.target.value).toISOString() : ""})}/></label>
        <label className="field">Internal reason<textarea maxLength={500} value={personal.reason} onChange={e=>setPersonal({...personal,reason:e.target.value})}/></label>
      </> : <>
        <p>Clear a global checkbox to block a feature for everyone, including customers with individual access. Guest rules apply to anyone who signs out.</p>
        <label className="field">Restricted actions<select value={policy.mode} onChange={e=>setPolicy({...policy,mode:e.target.value as Policy["mode"]})}>
          <option value="popup">Show message</option><option value="hide">Hide controls</option><option value="disable">Disable controls</option>
          <option value="login">Send guests to sign in</option><option value="denied">Open access denied page</option></select></label>
        <label className="field">Customer message<input required maxLength={250} value={policy.message} onChange={e=>setPolicy({...policy,message:e.target.value})}/></label>
      </>}
      <p>Viewing the cart or wishlist is required to change it. Checkout also requires cart access and visible prices.</p>
      <div style={{overflowX:"auto"}}><table style={{width:"100%"}}><thead><tr><th>Feature</th>{customer ? <><th>Default</th><th>Override</th></> :
        <><th>Global</th><th>Guests</th><th>Signed in</th></>}</tr></thead>
        <tbody>{keys.map(k=><tr key={k}><td style={{padding:"10px 0"}}>{features[k]}</td>
          {customer ? <><td>{policy.global[k]===false ? "Globally blocked" : policy.member[k]===false ? "Blocked" : "Allowed"}</td>
            <td><select aria-label={features[k]} value={String(personal.rules[k] ?? "")} onChange={e=>setPersonal({...personal,rules:{...personal.rules,[k]:e.target.value==="" ? undefined : e.target.value==="true"}})}>
              <option value="">Use default</option><option value="true">Allow</option><option value="false">Block</option></select></td></> :
            groups.map(g=><td key={g}><input type="checkbox" aria-label={features[k]+" "+g} disabled={g!=="global" && policy.global[k]===false}
              checked={policy[g][k]!==false} onChange={e=>setPolicy({...policy,[g]:{...policy[g],[k]:e.target.checked}})}/></td>)}
        </tr>)}</tbody></table></div>
      <div className="row"><button className="primary" disabled={busy} onClick={save}>Save permissions</button>
        <button onClick={()=>customer ? setPersonal(inherit) : setPolicy(defaults)}>Restore defaults</button></div>
    </div>}
  </div>;
}
