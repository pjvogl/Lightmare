const paperOrigin = "https://paper-api.alpaca.markets";
const dataOrigin = "https://data.alpaca.markets";
const storageKey = "lightmare-paper-roundtrip-v1";
const symbol = "AAPL";
const order = {symbol, type:"market", time_in_force:"day"};
const terminal = new Set(["filled","canceled","expired","rejected"]);
const pause = () => new Promise(resolve => setTimeout(resolve,1500));

function validQuantity(value) {
  return typeof value === "string" && /^\d+(?:\.\d{1,9})?$/.test(value) && Number(value) > 0;
}

function fill(order) {
  if (!order) return null;
  return {
    status:order.status, orderId:order.id, quantity:order.filled_qty,
    price:order.filled_avg_price, time:order.filled_at
  };
}

export async function roundTrip(api, store, {
  now = Date.now, uuid = () => crypto.randomUUID(), wait = pause, progress = () => {}
} = {}) {
  const account = await api.paper("/v2/account");
  if (account?.status !== "ACTIVE" || account.trading_blocked !== false || typeof account.id !== "string") {
    throw Error("Alpaca did not return an active, unrestricted paper account.");
  }
  const bytes = await crypto.subtle.digest("SHA-256",new TextEncoder().encode(account.id));
  const accountTag = Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2,"0")).join("");
  let run = store.read();
  const lookup = id => api.paper("/v2/orders:by_client_order_id?client_order_id=" + encodeURIComponent(id),{missing:true});
  const quote = async () => {
    try {
      const {quote} = await api.data("/v2/stocks/AAPL/quotes/latest?feed=iex");
      if (Number.isFinite(quote?.bp) && quote.bp > 0 && Number.isFinite(quote.ap) && quote.ap >= quote.bp &&
          typeof quote.t === "string" && now() - Date.parse(quote.t) >= 0 && now() - Date.parse(quote.t) <= 300000) {
        return {bid:quote.bp,ask:quote.ap,time:quote.t};
      }
    } catch { /* The receipt can still report broker fills when the comparison quote is unavailable. */ }
    return null;
  };
  const hours = async minimum => {
    const clock = await api.paper("/v2/clock");
    if (clock?.is_open !== true || !(Date.parse(clock.next_close) - now() >= minimum)) {
      throw Error("The paper test needs the regular market to be open. Start at least 15 minutes before closing.");
    }
  };
  const poll = async (id, current) => {
    for (let count = 0; count < 20 && !terminal.has(current?.status); count++) {
      await wait();
      current = await lookup(id);
    }
    return current;
  };

  if (run) {
    if (run.accountTag !== accountTag) throw Error("Resume with the same Alpaca paper account.");
    if (run.complete) return run;
  } else {
    await hours(900000);
    const [asset, position, openOrders, buyQuote] = await Promise.all([
      api.paper("/v2/assets/AAPL"),
      api.paper("/v2/positions/AAPL",{missing:true}),
      api.paper("/v2/orders?status=open&symbols=AAPL&limit=1"),
      quote()
    ]);
    if (asset?.tradable !== true || asset?.fractionable !== true) throw Error("AAPL is unavailable for fractional paper trading on this account.");
    if (position !== null || !Array.isArray(openOrders) || openOrders.length) {
      throw Error("This test needs an Alpaca paper account with no AAPL position or open AAPL order.");
    }
    run = {symbol, notional:5, accountTag, id:"lm-paper-" + uuid().replaceAll("-", ""), startedAt:new Date(now()).toISOString(), buyQuote};
    store.write(run);
    progress("Submitting the $5 paper buy…");
    await api.paper("/v2/orders",{body:{...order,side:"buy",notional:"5.00",client_order_id:run.id + "-buy"}});
  }

  progress("Waiting for Alpaca’s paper buy fill…");
  const buy = await poll(run.id + "-buy",await lookup(run.id + "-buy"));
  run = {...run,buy:fill(buy)};
  store.write(run);
  if (!buy) throw Error("The buy has not been confirmed. Check Alpaca Paper Orders and then resume. Lightmare will not submit another buy.");
  if (buy.symbol !== symbol || buy.side !== "buy" || !terminal.has(buy.status)) {
    throw Error("The buy is still pending or could not be matched. Resume to check again.");
  }
  if (!validQuantity(buy.filled_qty)) throw Error("The buy closed without a fill. Check the order in Alpaca Paper Orders.");
  let sell = await lookup(run.id + "-sell");
  if (!sell) {
    await hours(60000);
    const position = await api.paper("/v2/positions/AAPL",{missing:true});
    if (position?.side !== "long" || Number(position.qty) !== Number(buy.filled_qty) ||
        Number(position.qty_available ?? position.qty) !== Number(buy.filled_qty)) {
      throw Error("The AAPL position no longer matches this test. Check Alpaca Paper Orders and Positions before closing it.");
    }
    run = {...run,sellQuote:await quote()};
    store.write(run);
    progress("Submitting the paper sell for the filled quantity…");
    sell = await api.paper("/v2/orders",{
      body:{...order,side:"sell",qty:buy.filled_qty,client_order_id:run.id + "-sell"}
    });
  }
  progress("Waiting for Alpaca’s paper sell fill…");
  sell = await poll(run.id + "-sell",sell);
  const complete = sell?.status === "filled" && sell.symbol === symbol && sell.side === "sell" &&
    validQuantity(sell.filled_qty) && Number(sell.filled_qty) === Number(buy.filled_qty);
  run = {...run,sell:fill(sell),complete};
  store.write(run);
  if (!complete) throw Error(terminal.has(sell?.status)
    ? "The sell ended without closing the full quantity. Check your AAPL position in Alpaca Paper Trading."
    : "The sell is still pending. Resume to check its status.");
  return run;
}

export function receipt(run) {
  const {accountTag, ...result} = run;
  const qty = Number(run.buy?.quantity);
  const buy = Number(run.buy?.price);
  const sell = Number(run.sell?.price);
  if (run.complete && qty > 0 && buy > 0 && sell > 0) {
    result.fillPnl = (sell - buy) * qty;
    if (run.buyQuote && run.sellQuote) {
      result.modeledPnl = (run.sellQuote.bid * 0.9995 - run.buyQuote.ask * 1.0005) * qty;
      result.fillVsModel = result.fillPnl - result.modeledPnl;
    }
  }
  return result;
}

if (typeof document !== "undefined") {
  const get = id => document.getElementById(id);
  const form = get("roundtrip-form");
  const button = get("execute");
  const status = get("status");
  const store = {
    read: () => JSON.parse(localStorage.getItem(storageKey) || "null"),
    write: value => localStorage.setItem(storageKey,JSON.stringify(value))
  };
  const refresh = () => {
    const run = store.read();
    button.disabled = Boolean(run?.complete) || !navigator.locks;
    button.textContent = run?.complete ? "Paper test complete" : run ? "Resume paper test" : "Buy and sell $5 in paper mode";
    const info = get("receipt");
    info.replaceChildren();
    if (!run) return;
    const data = receipt(run);
    for (const [label,item] of [["Buy",data.buy],["Sell",data.sell]]) {
      const row = document.createElement("p");
      row.textContent = item ? label + " · " + item.status + " · " + (item.quantity ?? "—") +
        " shares at $" + (item.price ?? "—") + (item.time ? " · " + new Date(item.time).toLocaleString() : "") : label + " pending";
      info.append(row);
    }
    if (Number.isFinite(data.fillPnl)) {
      const row = document.createElement("p");
      row.textContent = "Broker paper P&L before fees: $" + data.fillPnl.toFixed(4) +
        (Number.isFinite(data.modeledPnl) ? " · modeled: $" + data.modeledPnl.toFixed(4) +
          " · fill minus model: $" + data.fillVsModel.toFixed(4) : " · model comparison unavailable");
      info.append(row);
    }
    get("download").hidden = false;
  };
  form.addEventListener("submit",async event => {
    event.preventDefault();
    const key = get("key").value.trim();
    const secret = get("secret").value.trim();
    get("key").value = "";
    get("secret").value = "";
    button.disabled = true;
    let action = "Checking Alpaca Paper Trading…";
    status.textContent = action;
    const read = async (origin,path,{body,missing} = {}) => {
      const headers = {"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret};
      if (body) headers["Content-Type"] = "application/json";
      let response;
      try {
        response = await fetch(origin + path,{
          method:body ? "POST" : "GET",headers,body:body ? JSON.stringify(body) : undefined,
          credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(10000)
        });
      } catch { throw Error("Could not confirm Alpaca’s response. Check Paper Orders before retrying."); }
      if (missing && response.status === 404) return null;
      if ([401,403].includes(response.status)) throw Error("Alpaca denied access. Check your paper keys and account permissions.");
      if (!response.ok) throw Error("Alpaca returned HTTP " + response.status + ". Check Alpaca Paper Orders before retrying.");
      return response.json();
    };
    try {
      await navigator.locks.request(storageKey,{ifAvailable:true},async lock => {
        if (!lock) throw Error("A paper test is already running in another tab.");
        await roundTrip({paper:(...args)=>read(paperOrigin,...args),data:(...args)=>read(dataOrigin,...args)},
          store,{progress:message=>{status.textContent=message;}});
        action = "Alpaca confirmed both paper fills.";
      });
    } catch (error) { action = error.message; }
    finally { status.textContent = action; refresh(); }
  });
  get("download").onclick = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(receipt(store.read()),null,2)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = "lightmare-alpaca-paper-receipt.json";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  if (!navigator.locks) status.textContent = "Open this page in a browser that supports Web Locks to run the paper test.";
  refresh();
}
