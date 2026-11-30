import { createHash } from "node:crypto";
import { roundTrip } from "../dist/alpaca-paper-roundtrip.mjs";

const key = process.env.ALPACA_PAPER_KEY_ID;
const secret = process.env.ALPACA_PAPER_SECRET_KEY;
const id = "lm-paper-backgroundv1";

function request(origin) {
  return async (path, { body, missing } = {}) => {
    const headers = { "APCA-API-KEY-ID":key, "APCA-API-SECRET-KEY":secret };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(origin + path, {
      method:body ? "POST" : "GET", headers, body:body ? JSON.stringify(body) : undefined,
      redirect:"error", signal:AbortSignal.timeout(8000)
    });
    if (missing && response.status === 404) return null;
    if (!response.ok) throw Error("Alpaca request failed with HTTP " + response.status + ".");
    return response.json();
  };
}

async function main() {
  if (!key || !secret) {
    console.log("Paper runner idle until both repository secrets are configured.");
    return;
  }
  const paper = request("https://paper-api.alpaca.markets");
  const data = request("https://data.alpaca.markets");
  const account = await paper("/v2/account");
  if (account?.status !== "ACTIVE" || account.trading_blocked !== false || typeof account.id !== "string") {
    throw Error("Alpaca did not confirm an active paper account.");
  }
  const buy = await paper("/v2/orders:by_client_order_id?client_order_id=" + id + "-buy", {missing:true});
  const sell = await paper("/v2/orders:by_client_order_id?client_order_id=" + id + "-sell", {missing:true});
  if (buy?.status === "filled" && sell?.status === "filled" && buy.symbol === "AAPL" &&
      sell.symbol === "AAPL" && buy.side === "buy" && sell.side === "sell" &&
      Number(buy.filled_qty) > 0 && Number(buy.filled_qty) === Number(sell.filled_qty)) {
    console.log("The one-time Alpaca paper round trip already completed. Both fills are in Alpaca Paper Orders.");
    return;
  }
  const clock = await paper("/v2/clock");
  if (!clock?.is_open) {
    console.log("Regular market closed. The runner will check again on its next scheduled run.");
    return;
  }
  if (sell && !buy) throw Error("Unexpected sell without a matching buy. Check Alpaca Paper Orders.");
  let state = buy ? {id, accountTag:createHash("sha256").update(account.id).digest("hex")} : null;
  await roundTrip({paper,data}, {read:()=>state,write:value=>{state=value;}}, {
    uuid:()=>"background-v1".replace("-", ""), progress:message=>console.log(message)
  });
  console.log("Alpaca confirmed both simulated fills. See Alpaca Paper Orders for execution prices.");
}

main().catch(error => {
  const message = error instanceof Error ? error.message : "";
  if (/^(Alpaca |The buy |The sell |The paper test |Could not |This test |AAPL |Unexpected |Resume )/.test(message)) console.error(message);
  else console.error("Paper runner could not complete the request. Check Alpaca Paper Orders.");
  process.exitCode = 1;
});
