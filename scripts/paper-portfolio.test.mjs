import { test } from "node:test";
import assert from "node:assert/strict";
import { planEntry, planExit, reconcileFills, submitIntent } from "./paper-portfolio.mjs";

const date = "2026-12-01";
const at = clock => date + "T" + clock + ":00-05:00";
const session = {date,cutoff:at("09:20"),open:at("09:30"),entryDeadline:at("09:35"),exitAt:at("15:50"),close:at("16:00")};
const entry = {session,now:Date.parse(at("09:30")), decision:{book:"C",date,side:"buy",recordedAt:at("09:19"),researchApproved:true,symbol:"TEST"},
  quote:{symbol:"TEST",bid:20,ask:20.01,quotedAt:at("09:30")},asset:{symbol:"TEST",tradable:true,fractionable:true},
  account:{status:"ACTIVE",trading_blocked:false,cash:"5.00"}};

test("qualifies one five-dollar entry and stays in cash for stale quotes or cash decisions",()=>{
  assert.equal(planEntry(entry).notional,"5.00");
  assert.equal(planEntry({...entry,quote:{...entry.quote,quotedAt:at("09:28")}}),null);
  assert.equal(planEntry({...entry,decision:{...entry.decision,side:"cash"}}),null);
});
test("reconciles a recovered partial fill and sizes exit from exact shares",()=>{
  const order={symbol:"TEST",id:"entry",side:"buy",status:"canceled",filled_qty:"0.123456789"};
  const fill={symbol:"TEST",id:"fill1",order_id:"entry",side:"buy",qty:"0.123456789",price:"20",transaction_time:at("09:31")};
  const snapshot={orders:[order],activities:[fill,fill],symbol:"TEST",position:{symbol:"TEST",side:"long",qty:"0.123456789"}};
  assert.equal(reconcileFills(snapshot).fills.length,1);
  assert.equal(planExit({...snapshot,session,now:Date.parse(at("15:51"))}).intent.qty,"0.123456789");
  assert.equal(planExit({...snapshot,activities:[],session,now:Date.parse(at("15:51"))}).action,"pause");
  assert.throws(()=>reconcileFills({...snapshot,activities:[fill,{...fill,qty:"0.01"}]}),/Conflicting/);
  const sell={symbol:"TEST",id:"exit",side:"sell",status:"filled",filled_qty:fill.qty};
  const sold={...fill,id:"fill2",order_id:"exit",side:"sell"};
  assert.equal(reconcileFills({...snapshot,orders:[order,sell],activities:[fill,sold],position:null}).flat,true);
});
test("recovers an accepted order after a timeout without placing a duplicate",async()=>{
  const intent=planEntry(entry);
  let state="claimed", saved, count=0;
  const ledger={claim:async()=>({state}),acknowledge:async()=>{}};
  const broker={findByClientId:async()=>saved,submit:async()=>{count++;state="existing";saved={...intent,id:"accepted"};throw Error("timeout");}};
  await assert.rejects(submitIntent({intent,ledger,broker}),/timeout/);
  assert.equal((await submitIntent({intent,ledger,broker})).id,"accepted");
  assert.equal(count,1);
});
