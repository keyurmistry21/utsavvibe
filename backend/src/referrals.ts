import { defaultReferrals, referralCurrencies, type ReferralSettings } from "../../shared/referralTerms.js";
import { randomBytes } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db.js";
import { getSetting } from "./appSettings.js";
import { newCode } from "./giftCards.js";

const bad = (message: string) => Object.assign(new Error(message), { status: 409 });
const day = 86_400_000;

const member = (customerId: string) => prisma.referralMember.upsert({
  where: { customerId }, update: {}, create: { customerId, code: randomBytes(12).toString("hex") },
});

const priorPurchase = (customerId: string): Prisma.OrderWhereInput => ({
  customerId, OR: [{ paymentStatus: { in: ["paid", "refunded"] } }, { manualPaidAmount: { gt: 0 } }, { refundedAmount: { gt: 0 } }],
});

export async function acceptInvitation(customerId: string, code: string) {
  if (!(await getSetting("referrals")).enabled) throw bad("Refer & Earn is currently off.");
  const sender = await prisma.referralMember.findUnique({ where: { code } });
  if (!sender || sender.customerId === customerId) throw bad("Use an invitation from another customer.");
  if (await prisma.order.count({ where: priorPurchase(customerId) })) throw bad("This offer is for first purchases only.");
  await member(customerId);
  const linked = await prisma.referralMember.updateMany({
    where: { customerId, inviterId: null, orderId: null }, data: { inviterId: sender.customerId },
  });
  if (!linked.count && (await prisma.referralMember.findUnique({ where: { customerId } }))?.inviterId !== sender.customerId)
    throw bad("You have already accepted another invitation.");
}

export function friendDiscount(subtotal: number, amounts = defaultReferrals.amounts.GBP, percent = defaultReferrals.percent) {
  return subtotal < amounts.minimum ? 0 : Math.min(amounts.maximum, Math.round(subtotal * percent / 100));
}

export async function referralOffer(customerId: string, subtotal: number, currency: string) {
  const key = referralCurrencies.find(c => c === currency);
  if (!key) return null;
  const config = await getSetting("referrals");
  if (!config.enabled) return null;
  const terms = config.amounts[key];
  const amount = friendDiscount(subtotal, terms, config.percent);
  if (!amount) return null;
  const invite = await prisma.referralMember.findUnique({ where: { customerId }, include: { order: { select: { paymentStatus: true } } } });
  if (!invite?.inviterId || invite.giftCardId || (invite.order && invite.order.paymentStatus !== "failed")) return null;
  if (await prisma.order.count({ where: priorPurchase(customerId) })) return null;
  return { customerId, amount, key, subtotal, reward: terms.reward, days: config.days, previousOrder: invite.orderId };
}

// The order and the invitation reservation commit together. Only failed payments can be retried.
export async function reserveReferral(tx: Prisma.TransactionClient, offer: NonNullable<Awaited<ReturnType<typeof referralOffer>>>, customerId: string, orderId: string) {
  const stale = bad("This referral offer changed. Refresh the cart before paying.");
  if (customerId !== offer.customerId) throw stale;
  const settings = await tx.$queryRaw<{ value: string }[]>`SELECT value FROM Setting WHERE \`key\` = 'referrals' LOCK IN SHARE MODE`;
  if (!settings[0]) throw stale;
  const config: ReferralSettings = { ...defaultReferrals, ...JSON.parse(settings[0].value) };
  const terms = config.amounts[offer.key];
  if (!config.enabled || config.days !== offer.days || terms.reward !== offer.reward ||
      friendDiscount(offer.subtotal, terms, config.percent) !== offer.amount) throw stale;
  const claimed = await tx.referralMember.updateMany({
    where: { customerId, orderId: offer.previousOrder, giftCardId: null, inviterId: { not: null } },
    data: { orderId, rewardMinor: offer.reward, waitDays: offer.days },
  });
  // A locking read sees purchases committed since the cart was quoted.
  const prior = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM \`Order\`
    WHERE customerId = ${customerId} AND id <> ${orderId}
    AND (paymentStatus IN ('paid', 'refunded') OR manualPaidAmount > 0 OR refundedAmount > 0) LIMIT 1 FOR UPDATE`;
  if (!claimed.count || prior.length) throw stale;
}

export async function referralAccount(customerId: string) {
  const config = await getSetting("referrals");
  const { enabled } = config;
  const profile = enabled ? await member(customerId) : null;
  const referrals = await prisma.referralMember.findMany({
    where: { inviterId: customerId, orderId: { not: null } },
    select: { giftCardId: true, order: { select: { paymentStatus: true, status: true, refundedAmount: true } } },
  });
  const ids = referrals.flatMap(r => r.giftCardId ? [r.giftCardId] : []);
  const cards = ids.length ? await prisma.giftCard.findMany({
    where: { id: { in: ids }, active: true }, orderBy: { createdAt: "desc" },
    select: { code: true, currency: true, balance: true },
  }) : [];
  const pending = referrals.filter(r => !r.giftCardId && r.order?.paymentStatus === "paid" && !r.order.refundedAmount && r.order.status !== "cancelled").length;
  const invited = !!profile?.inviterId && !profile.orderId && !(await prisma.order.count({ where: priorPurchase(customerId) }));
  return { config, code: profile?.code ?? null, cards, pending, invited };
}

export async function issueReferralRewards(now = new Date()) {
  const due = await prisma.$queryRaw<{ orderId: string; inviterId: string; rewardMinor: number; waitDays: number }[]>`
    SELECT r.orderId, r.inviterId, r.rewardMinor, r.waitDays
    FROM ReferralMember r JOIN \`Order\` o ON o.id = r.orderId
    WHERE r.giftCardId IS NULL AND r.inviterId IS NOT NULL
      AND o.paymentStatus = 'paid' AND o.status = 'fulfilled' AND o.refundedAmount = 0
      AND DATE_ADD(o.shippedAt, INTERVAL r.waitDays DAY) <= ${now}
    ORDER BY o.shippedAt LIMIT 100`;
  for (const { orderId, inviterId, rewardMinor: reward, waitDays } of due) {
    const qualified = { paymentStatus: "paid", status: "fulfilled", refundedAmount: 0, shippedAt: { lte: new Date(+now - waitDays * day) } };
    if (!orderId || !inviterId) continue;
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM \`Order\` WHERE id = ${orderId} FOR UPDATE`;
      const order = await tx.order.findFirst({ where: { id: orderId, ...qualified, referral: { is: { giftCardId: null, inviterId } } } });
      if (!order) return;
      const sender = await tx.customer.findUnique({ where: { id: inviterId } });
      if (!sender) return;
      const card = await tx.giftCard.create({ data: {
        currency: order.currency, code: newCode(), balance: reward, initialAmount: reward, recipientEmail: sender.email,
        note: "Refer & Earn", txs: { create: { amount: reward, kind: "issue", note: "Refer & Earn" } },
      } });
      await tx.referralMember.update({ where: { orderId }, data: { giftCardId: card.id } });
    });
  }
}

export function startReferralRewards() {
  const run = () => issueReferralRewards().catch(error => console.error("Referral reward processing failed", error));
  void run();
  setInterval(run, 15 * 60_000).unref();
}
