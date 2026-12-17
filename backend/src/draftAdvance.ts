import { z } from "zod";

export const advanceInput = z.object({
  amount: z.number().int().positive(),
  expectedTotal: z.number().int().positive(),
  currency: z.string().min(1),
  method: z.enum(["cash", "bank_transfer", "other"]),
  notify: z.boolean().default(false),
}).refine(a => a.amount < a.expectedTotal, "An advance must be less than the order total.");

export type Advance = z.infer<typeof advanceInput>;

export function advanceFields(order: { total: number; currency: string; tags: string }, advance: Advance) {
  if (order.total !== advance.expectedTotal || order.currency !== advance.currency)
    throw Object.assign(new Error("The total changed. Review the advance before recording it."), { status: 409 });
  const tags = new Set<string>(JSON.parse(order.tags));
  tags.add("pre-booking");
  return {
    status: "open", paymentStatus: "pending", paymentMethod: advance.method,
    manualPaidAmount: advance.amount, tags: JSON.stringify([...tags]),
    stripeSessionId: null, paymentLinkUrl: null, paymentExpiredAt: null,
  };
}
