import test, {type TestContext} from "node:test";
import assert from "node:assert/strict";
import { defaults, inherit, resolveAccess } from "../../shared/customerAccess.js";
import { changes, verifyCart } from "./basket.js";
import { prisma } from "./db.js";
import { enforceAccess } from "./customerAccess.js";
import type { Request, Response } from "express";

function mockSettings(t:TestContext, value:string|null){
  const original = prisma.setting.findUnique;
  prisma.setting.findUnique = (async()=>value ? {value} : null) as unknown as typeof original;
  t.after(()=>{prisma.setting.findUnique=original;});
}
test("global denial wins over an individual grant and overrides expire",()=>{
  const policy = {...defaults,global:{cart:false},member:{order:false}};
  const personal = {...inherit, rules:{cart:true,order:true},until:new Date(100).toISOString(),reason:"private"};
  assert.deepEqual(resolveAccess(policy,true,personal,99).denied,["cart"]);
  assert.deepEqual(resolveAccess(policy,true,personal,100).denied,["cart","order"]);
  assert.equal(resolveAccess(policy,true,{...personal,blocked:true},99).blocked,true);
  assert.equal(resolveAccess(policy,false,personal,99).blocked,false);
  assert.ok(!JSON.stringify(resolveAccess(policy,true,personal,99)).includes("private"));
});
test("replacement and quantity changes require the correct actions",()=>{
  const item = {variantId:"one",title:"One",quantity:1};
  assert.deepEqual(changes([item],[{...item,quantity:2}],true),["add"]);
  assert.deepEqual(changes([item],[],true),["remove"]);
  assert.deepEqual(changes(["one"],["two"],false),["like","unlike"]);
  assert.deepEqual(changes([item],[{...item,variantId:"two"}],true),["add","remove"]);
});
test("guest API checks reject checkout, reviews and discount codes",async t=>{
  const policy = {...defaults,guest:{checkout:false,review:false,coupon:false}};
  mockSettings(t,JSON.stringify(policy));
  for(const [path,body,expected] of [["/CHECKOUT/",{},403],["/reviews/item",{},403],["/quote",{discountCode:"CODE"},403],["/quote",{},200]] as const){
    let status=0;
    const req = {path,header:()=>undefined,method:"POST",body} as unknown as Request;
    const res = {locals:{},set(){},status(n:number){status=n;return this;},json(){}} as unknown as Response;
    await enforceAccess(req,res,()=>{status=200;});
    assert.equal(status,expected);
  }
});
test("restricted checkout cannot add a new item through the checkout payload",async t=>{
  mockSettings(t,null);
  const access=resolveAccess({...defaults,member:{add:false}},true);
  await assert.rejects(verifyCart({} as Request,"customer",access,"UK",[{variantId:"one",quantity:1}]),{status:403});
});
