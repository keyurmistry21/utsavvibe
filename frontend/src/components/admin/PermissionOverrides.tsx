"use client";

import { useApi } from "./hooks";
import { useCan } from "@/lib/perms";
import { ACTION_WORD } from "./Roles";

// Per-person changes on top of their role: for any permission, keep the role's setting, always allow it, or always refuse it.
export function PermissionOverrides({ rolePerms, grants, revokes, onChange, disabled }: { rolePerms: string[]; grants: string[]; revokes: string[]; onChange: (grants: string[], revokes: string[]) => void; disabled?: boolean }) {
  const { data } = useApi<{ groups: { group: string; items: { key: string; label: string }[] }[] }>("/users/meta");
  const { can } = useCan();
  const roleHas = (k: string) => rolePerms.includes(k) || (k.endsWith(".view") && rolePerms.includes(k.replace(/\.view$/, ".manage")));
  const state = (k: string) => (revokes.includes(k) ? "deny" : grants.includes(k) ? "allow" : "role");
  const set = (k: string, v: "role" | "allow" | "deny") => onChange(v === "allow" ? [...new Set([...grants, k])] : grants.filter((x) => x !== k), v === "deny" ? [...new Set([...revokes, k])] : revokes.filter((x) => x !== k));
  const n = grants.length + revokes.length;
  return (
    <details className="po">
      <summary>Extra permissions for this person{n ? <span className="po-n">{n} changed</span> : null}</summary>
      <p className="muted" style={{ marginTop: 0 }}>Their role decides most things. Use this only for an exception, for example letting one Seller export orders. You can only give access you have yourself.</p>
      {data?.groups.map((g) => (
        <div key={g.group} className="po-group">
          <h5>{g.group}</h5>
          {g.items.some((i) => i.key === "appointments.view") && <p className="muted">View is required for Add, Edit and Export.</p>}
          {g.items.map((i) => {
            const s = state(i.key);
            const blocked = disabled || (s !== "allow" && !can(i.key) && !roleHas(i.key));
            return (
              <div key={i.key} className={`po-row ${s}`}>
                <span className="po-l"><b>{ACTION_WORD(i.key)}</b> {i.label}</span>
                <span className="po-seg" role="group" aria-label={i.label}>
                  <button type="button" disabled={disabled} className={s === "role" ? "on" : ""} onClick={() => set(i.key, "role")}>Role {roleHas(i.key) ? "✓" : "–"}</button>
                  <button type="button" disabled={blocked} className={s === "allow" ? "on allow" : ""} onClick={() => set(i.key, "allow")}>Allow</button>
                  <button type="button" disabled={disabled} className={s === "deny" ? "on deny" : ""} onClick={() => set(i.key, "deny")}>Deny</button>
                </span>
              </div>
            );
          })}
        </div>
      ))}
    </details>
  );
}
