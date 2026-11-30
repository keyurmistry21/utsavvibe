import { prisma, nextOrderNumber } from "./db.js";
const [M1, S1, S2] = (await import("node:fs")).readFileSync("/tmp/ids", "utf8").trim().split(" ");
const mk = await prisma.market.findFirst({ where: { code: "CA" } });
const us = await prisma.market.findFirst({ where: { code: "US" } });
const mkOrder = async (by: string | null, locId: string | null, m: typeof mk, tag: string) => prisma.$transaction(async (tx) => tx.order.create({ data: { number: await nextOrderNumber(tx), marketId: m!.id, currency: m!.currency, subtotal: 1000, tax: 0, shipping: 0, total: 1000, status: "open", paymentStatus: "paid", channel: "in_store", createdById: by, salespersonId: by, locationId: locId, shippingName: tag, shippingAddress: "{}", tags: '["zzrbac"]', notes: "" } }));
const tor = "cmw9p1wsa0001p956ianjinum", chi = "cmwweobmx000citwuw315a8bc";
const a = await mkOrder(S1, tor, mk, "A seller1 toronto"), b = await mkOrder(S2, tor, mk, "B seller2 toronto"), c = await mkOrder(M1, chi, us, "C chicago us");
console.log(JSON.stringify({ a: a.id, b: b.id, c: c.id }));
process.exit(0);
