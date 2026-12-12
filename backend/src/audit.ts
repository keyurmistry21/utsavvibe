import type { Request } from "express";
import { prisma } from "./db.js";

type U = { id: string; email: string } | null | undefined;

/** Never put passwords, tokens or card data in `detail`. */
export async function audit(req: Request | undefined, action: string, detail = "", user?: U, orderId?: string) {
  const u = user ?? (req as (Request & { user?: U }) | undefined)?.user;
  await prisma.auditLog
    .create({ data: {
      userId: u?.id?.startsWith("key:") ? null : (u?.id ?? null), userEmail: u?.email ?? "",
      action, detail: detail.slice(0, 500), ip: (req?.ip ?? "").slice(0, 64), orderId,
    } })
    .catch((e) => console.error("audit failed:", (e as Error).message));
}

export function auditOrder(req: Request | undefined, order: { id: string; number: number }, action: string, detail = "") {
  return audit(req, action, detail ? `#${order.number} (${detail})` : `#${order.number}`, undefined, order.id);
}
