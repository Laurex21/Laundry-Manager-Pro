import { strict as assert } from "node:assert";
import { test } from "node:test";
import { checkedStatus, coursePrice } from "./consulting-course-payments";

const id = "course-attempt";
const amount = { country:"CMR", currency:"XAF", amount:"150000.00" };
const confirmed = { checkoutId:id, clientReferenceId:id, checkoutCode:"test", status:"COMPLETED",
  amounts:[amount], deposit:{...amount,status:"COMPLETED"} };

test("confirms only the expected course payment", () => {
  assert.equal(checkedStatus(id,"test",confirmed,coursePrice),"COMPLETED");
  for (const change of [{checkoutId:"another"}, {clientReferenceId:"another"}, {checkoutCode:"other"},
    {amounts:[]}, {deposit:undefined}, {deposit:{...amount,status:"FAILED"}},
    {deposit:{...confirmed.deposit,amount:"10"}}, {deposit:{...confirmed.deposit,currency:"USD"}},
    {deposit:{...confirmed.deposit,country:"GHA"}}]) {
    assert.throws(()=>checkedStatus(id,"test",{...confirmed,...change},coursePrice));
  }
});
test("pending, declined, expired or cancelled attempts grant no access", () => {
  for (const status of ["EXPIRED","FAILED","CANCELLED","WAITING_PAYMENT","PROCESSING","UNKNOWN"]) {
    assert.notEqual(checkedStatus(id,"test",{...confirmed,status},coursePrice),"COMPLETED");
  }
  assert.equal(checkedStatus(id,null,{...confirmed,status:"WAITING_PAYMENT",deposit:{...amount,status:"FAILED"}},coursePrice),"PENDING");
});

test("honours the amount quoted for each sandbox attempt", () => {
  assert.equal(coursePrice, 150_000);
  const previousAmount = { ...amount, amount: "100.00" };
  const previous = { ...confirmed, amounts: [previousAmount], deposit: { ...previousAmount, status: "COMPLETED" } };
  assert.equal(checkedStatus(id, "test", previous, 100), "COMPLETED");
  assert.throws(() => checkedStatus(id, "test", previous, coursePrice));
  assert.throws(() => checkedStatus(id, "test", confirmed, 100));
});

import { buildPaymentConversion } from "./consulting-currencies";

test("selects eligible deposits, falls back to an eligible currency and preserves independent countries", async () => {
  const operation = (currency:string, max:string, status="OPERATIONAL") => ({currency,operationTypes:[{DEPOSIT:{
    minTransactionLimit:"1",maxTransactionLimit:max,decimalsInAmount:"TWO_PLACES",status,
  }}]});
  const countries = [
    {country:"CMR",providers:[{currencies:[operation("XAF","200000")]}]},
    {country:"COD",providers:[{currencies:[operation("CDF","2000"),operation("USD","900")]}]},
    {country:"GHA",providers:[{currencies:[operation("GHS","100000","CLOSED")]}]},
  ];
  const now = new Date("2026-11-28T10:00:00Z");
  const fx = async () => Response.json([{base:"XAF",quote:"USD",rate:0.00175,date:"2026-11-27"},
    {base:"XAF",quote:"CDF",rate:3.4,date:"2026-11-27"}]);
  const quote = await buildPaymentConversion(150000,{countries},fx,now);
  assert.deepEqual(quote.amounts.map(a=>a.currency),["XAF","USD"]);
  assert.equal(quote.amounts[1].amount,"262.50");
  const result = {...confirmed, amounts:quote.amounts, deposit:{...quote.amounts[1],status:"COMPLETED"}};
  assert.equal(checkedStatus(id,"test",result,150000,quote),"COMPLETED");
  for (const amounts of [[quote.amounts[0]], [quote.amounts[1],quote.amounts[1]]])
    assert.throws(()=>checkedStatus(id,"test",{...result,amounts},150000,quote));
  assert.throws(()=>checkedStatus(id,"test",{...result,deposit:{...result.deposit,amount:"262.49"}},150000,quote));
  for (const request of [async()=>{throw Error("offline")},async()=>Response.json([{base:"XAF",quote:"USD",rate:1,date:"2025-01-01"}])]) {
    assert.deepEqual((await buildPaymentConversion(150000,{countries},request,now)).amounts.map(a=>a.country),["CMR"]);
    await assert.rejects(buildPaymentConversion(150000,{countries:countries.slice(1)},request,now));
  }
});

test("honours actual active-conf deposit limits for a merchant wallet", async () => {
  const quote = (price: number, minAmount: string, maxAmount: string) => buildPaymentConversion(price, {
    countries: [{ country: "CMR", providers: [{ currencies: [{
      currency: "XAF", operationTypes: { DEPOSIT: { status: "OPERATIONAL", decimalsInAmount: "NONE", minAmount, maxAmount } },
    }] }] }],
  });
  for (const price of [10_000, 25_000, 50_000, 150_000])
    assert.equal((await quote(price, "10000", "150000")).amounts[0].amount, String(price));
  for (const price of [9999, 150001]) await assert.rejects(quote(price, "10000", "150000"));
  await assert.rejects(quote(150000, "", "150000"));
});
