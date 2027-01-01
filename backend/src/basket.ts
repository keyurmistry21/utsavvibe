import { Router } from "express";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { readCookie } from "./auth.js";
import { prisma } from "./db.js";
import type { Access, Feature } from "../../shared/customerAccess.js";

const id = z.string().min(1).max(150);
const line = z.object({
  variantId: id, title: z.string().max(1000), image: z.string().max(2048).nullable().optional(),
  quantity: z.number().int().min(1).max(99), inheritedLocation: z.boolean().optional(),
  pricingLocation: z.object({ id, name: z.string().max(250) }).optional().nullable()
});
const lines = z.array(line).max(150);
const ids = z.array(id).max(100);
const input = z.discriminatedUnion("kind", [
  z.object({kind:z.literal("cart"), before:lines, after:lines}),
  z.object({kind:z.literal("wishlist"), before:ids, after:ids})
]);
type Items = z.infer<typeof lines> | string[];
function quantities(items: Items) {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = typeof item === "string" ? item : JSON.stringify([item.variantId,item.pricingLocation?.id ?? null]);
    counts.set(key,(counts.get(key) ?? 0) + (typeof item === "string" ? 1 : item.quantity));
  }
  return counts;
}
export function changes(before: Items, after: Items, cart: boolean): Feature[] {
  const a = quantities(before), b = quantities(after);
  const result: Feature[] = [];
  if ([...b].some(([k,n]) => n > (a.get(k) ?? 0))) result.push(cart ? "add" : "like");
  if ([...a].some(([k,n]) => n > (b.get(k) ?? 0))) result.push(cart ? "remove" : "unlike");
  return result;
}
// Checkout cannot substitute items a shopper is forbidden to add or remove.
export async function verifyCart(req: import("express").Request, customerId:string|undefined, access:Access,
  market:string, items:{variantId:string;quantity:number;pricingLocationId?:string}[]){
  if(!access.denied.includes("add") && !access.denied.includes("remove")) return;
  const owner = customerId ? "member:"+customerId : "guest:"+readCookie(req,"uv_basket");
  const row = await prisma.setting.findUnique({where:{key:"basket:"+owner+":cart:"+market.toUpperCase()}});
  const requested = items.map(i=>({...i,title:"",pricingLocation:i.pricingLocationId ? {id:i.pricingLocationId,name:""} : undefined}));
  if(changes(JSON.parse(row?.value ?? "[]"),requested,true).some(k=>access.denied.includes(k)))
    throw Object.assign(new Error(access.message),{status:403});
}
// Keep existing member lists intact. Only claim guest lists when additions are allowed.
export async function claimGuestLists(req:import("express").Request, id:string, access:Access){
  const guest = readCookie(req,"uv_basket");
  if(!guest || !/^[0-9a-f-]{36}$/.test(guest)) return;
  const prefix = "basket:guest:"+guest+":";
  const rows = await prisma.setting.findMany({where:{key:{startsWith:prefix}}});
  for(const row of rows){
    const suffix = row.key.slice(prefix.length);
    const cart = suffix.startsWith("cart:");
    if(row.value==="[]" || access.denied.includes(cart?"cart":"wishlist") || access.denied.includes(cart?"add":"like")) continue;
    const key = "basket:member:"+id+":"+suffix;
    await prisma.$transaction(async tx=>{
      await tx.setting.upsert({where:{key},create:{key,value:"[]"},update:{}});
      const target = await tx.setting.updateMany({where:{key,value:"[]"},data:{value:row.value}});
      if(target.count) await tx.setting.deleteMany({where:{key:row.key,value:row.value}});
    });
  }
}
export const basket = Router();
basket.all("/:market", async (req,res) => {
  const market = z.string().regex(/^[a-zA-Z0-9-]{1,16}$/).parse(req.params.market).toUpperCase();
  const access: Access = res.locals.access;
  let guest = readCookie(req,"uv_basket");
  if (!guest || !/^[0-9a-f-]{36}$/.test(guest)) {
    guest = randomUUID();
    if (!access.member) res.cookie("uv_basket",guest,{httpOnly:true,sameSite:"lax",secure:process.env.NODE_ENV==="production",maxAge:2592000000,path:"/"});
  }
  const prefix = "basket:" + (access.member ? "member:"+res.locals.customerId : "guest:"+guest);
  const cart = prefix+":cart:"+market, wishlist = prefix+":wishlist";
  if (req.method === "GET") {
    const rows = await prisma.setting.findMany({where:{key:{in:[cart,wishlist]}}});
    const read = (key:string) => JSON.parse(rows.find(r=>r.key===key)?.value ?? "[]");
    return void res.json({cart:access.denied.includes("cart") ? [] : read(cart),
      wishlist:access.denied.includes("wishlist") ? [] : read(wishlist), access});
  }
  if (req.method !== "PUT" || !req.is("application/json")) return void res.sendStatus(405);
  if(!await prisma.market.findUnique({where:{code:market},select:{id:true}})) return void res.sendStatus(404);
  const {kind,before,after} = input.parse(req.body);
  const key = kind === "cart" ? cart : wishlist;
  if ([kind,...changes(before,after,kind==="cart")].some(k=>access.denied.includes(k as Feature)))
    return void res.status(403).json({error:access.message});
  const value = JSON.stringify(after);
  if (Buffer.byteLength(value)>60000) return void res.status(400).json({error:"This list is full."});
  await prisma.$transaction(async tx=>{
    await tx.setting.upsert({where:{key},create:{key,value:"[]"},update:{}});
    const [row] = await tx.$queryRaw<{value:string}[]>`SELECT \`value\` FROM \`Setting\` WHERE \`key\` = ${key} FOR UPDATE`;
    if (row.value !== JSON.stringify(before))
      throw Object.assign(new Error("This list changed. Reload the page to continue."),{status:409});
    await tx.setting.update({where:{key},data:{value}});
  });
  res.json(after);
});
