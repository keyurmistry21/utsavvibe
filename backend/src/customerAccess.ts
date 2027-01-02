import { Router, type RequestHandler } from "express";
import { z } from "zod";
import { prisma } from "./db.js";
import { customerFrom } from "./routes/account.js";
import { defaults, inherit, keys, resolveAccess, type Feature, type Access } from "../../shared/customerAccess.js";

const rules = z.object(Object.fromEntries(keys.map(k => [k, z.boolean().optional()]))).strict();
const policy = z.object({ global: rules, guest: rules, member: rules,
  mode: z.enum(["hide","disable","login","denied","popup"]), message: z.string().trim().min(1).max(250) });
const override = z.object({ rules, blocked: z.boolean(), until: z.union([z.literal(""), z.string().datetime()]), reason: z.string().max(500) });
const key = (id?: string) => id ? "customerAccess:" + id : "customerAccess";
async function load(id?: string) {
  const row = await prisma.setting.findUnique({ where: { key: key(id) } });
  return row ? JSON.parse(row.value) : id ? inherit : defaults;
}
export async function accessFor(id?: string) {
  return resolveAccess(await load(), !!id, id ? await load(id) : inherit);
}
export const accessAdmin = Router();
accessAdmin.all(["/", "/:id"], async (req, res) => {
  const id = z.string().optional().parse(req.params.id);
  if (id && !await prisma.customer.findUnique({where:{id},select:{id:true}})) return void res.sendStatus(404);
  if (req.method === "GET") return void res.json(await load(id));
  if (req.method !== "PUT") return void res.sendStatus(405);
  const value = JSON.stringify((id ? override : policy).parse(req.body));
  await prisma.setting.upsert({where:{key:key(id)},create:{key:key(id),value},update:{value}});
  res.json(JSON.parse(value));
});

const paths: Record<string, Feature> = {
  quote:"cart", checkout:"checkout", "saved-cart":"cart", recover:"cart",
  "payment-config":"checkout", "order-status":"track-order", "pickup-appointments":"book-appointment",
  gallery:"celebrations", pages:"pages", blog:"blog", collections:"collections", contact:"pages"
};
export const enforceAccess: RequestHandler = async (req,res,next) => {
  const path = req.path.toLowerCase().split("/").filter(Boolean);
  const [root, , section] = path;
  const catalog = root === "markets" && !!section;
  const feature = catalog ? section as Feature : Object.hasOwn(paths,root) ? paths[root] : undefined;
  const review = root === "reviews" && req.method === "POST";
  if (!feature && !review && !["access","basket","account","feeds","lookup"].includes(root)) return next();
  res.set("Cache-Control","private, no-store");
  const customer = await customerFrom(req);
  const access: Access = await accessFor(customer?.id);
  res.locals.customerId = customer?.id;
  res.locals.access = access;
  if (root === "access") return void res.json(access);
  if (root === "account" && path[1] === "logout") return next();
  const denied = (k: Feature) => access.denied.includes(k);
  if (access.blocked || (feature && denied(feature)) || (review && denied("review")) ||
      (root === "checkout" && (denied("order") || denied("cart"))) ||
      (["quote","checkout","saved-cart"].includes(root) && (denied("prices") || (req.body?.discountCode && denied("coupon")))) ||
      (["feeds","lookup"].includes(root) && (denied("products") || denied("prices"))))
    return void res.status(403).json({error:access.message});
  if (root==="checkout" && typeof req.body?.email==="string") {
    const owner = await prisma.customer.findUnique({where:{email:req.body.email.trim().toLowerCase()},select:{id:true}});
    if(owner && owner.id!==customer?.id) {
      const account = await accessFor(owner.id);
      if(account.denied.some(k=>["cart","checkout","order","prices"].includes(k) || (k==="coupon" && req.body.discountCode)))
        return void res.status(403).json({error:access.message});
    }
  }
  if (catalog && denied("prices")) {
    const send = res.json.bind(res);
    res.json = data => send(JSON.parse(JSON.stringify(data, (k,v) =>
      /^(price|compareAt|unitPrice|amount|minPrice|maxPrice)$/i.test(k) ? null :
      /^(prices|inStorePrices)$/i.test(k) ? undefined : v)));
  }
  next();
};
