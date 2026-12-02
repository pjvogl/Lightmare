const quantity = value => {
  const match = /^(\d+)(?:\.(\d{1,9}))?$/.exec(String(value));
  if (!match) throw Error("Invalid broker share quantity.");
  return BigInt(match[1]) * 1000000000n + BigInt((match[2] ?? "").padEnd(9,"0"));
};
const exactShares = units => (units / 1000000000n) + "." + (units % 1000000000n).toString().padStart(9,"0");
const terminal = new Set(["filled","canceled","expired","rejected"]);
const time = value => typeof value === "string" ? Date.parse(value) : NaN;

export function planEntry({decision, session, quote, asset, account, now}) {
  if (decision?.book !== "C" || decision.date !== session.date || decision.side !== "buy" ||
      !/^[A-Z][A-Z0-9.-]{0,9}$/.test(decision.symbol) || decision.researchApproved !== true ||
      !Number.isFinite(time(decision.recordedAt)) ||
      (decision.decisionAt == null ? time(decision.recordedAt) > time(session.cutoff) :
        time(decision.decisionAt) !== time(session.cutoff) || time(decision.recordedAt) < time(session.cutoff) ||
        time(decision.recordedAt) >= time(session.open)) ||
      time(decision.recordedAt) > now || !(now >= time(session.open) && now < time(session.entryDeadline))) return null;
  const {bid,ask,quotedAt} = quote ?? {};
  const age = now - time(quotedAt);
  if (quote?.symbol !== decision.symbol || !Number.isFinite(bid) || !Number.isFinite(ask) ||
      !(bid >= 2 && ask >= bid && (ask-bid)*20000/(ask+bid) <= 20) ||
      !(age >= 0 && age <= 60000) || asset?.fractionable !== true || asset?.tradable !== true ||
      asset.symbol !== decision.symbol || account?.status !== "ACTIVE" ||
      account.trading_blocked !== false || !(Number(account.cash) >= 5)) return null;
  return {
    client_order_id:"lm-c-" + session.date + "-in",symbol:decision.symbol,side:"buy",
    type:"market",time_in_force:"day",notional:"5.00"
  };
}

export function reconcileFills({orders, activities, position, symbol}) {
  const byOrder = new Map(orders.map(order=>[order.id,order]));
  const unique = new Map();
  for (const fill of activities) {
    if (!byOrder.has(fill.order_id)) continue;
    if (typeof fill.id !== "string" || !fill.id) throw Error("Fill has no broker activity ID.");
    const fingerprint = JSON.stringify([fill.order_id,fill.side,fill.symbol,fill.qty,fill.price,fill.transaction_time]);
    if (unique.has(fill.id) && unique.get(fill.id).fingerprint !== fingerprint) throw Error("Conflicting broker fill activity.");
    unique.set(fill.id,{fill,fingerprint});
  }
  const totals = new Map();
  let net = 0n;
  for (const {fill} of unique.values()) {
    const order = byOrder.get(fill.order_id);
    if (fill.symbol !== symbol || fill.side !== order.side ||
        !["buy","sell"].includes(fill.side) || !(Number(fill.price)>0) || !Number.isFinite(time(fill.transaction_time))) {
      throw Error("Broker fill does not match its order.");
    }
    const units = quantity(fill.qty);
    if (units === 0n) throw Error("Broker fill quantity is zero.");
    totals.set(order.id,(totals.get(order.id)??0n)+units);
    net += fill.side === "buy" ? units : -units;
  }
  const matchingOrders = orders.every(order=>order.symbol===symbol &&
    (totals.get(order.id)??0n)===quantity(order.filled_qty));
  const positionQty = position == null ? 0n : position.symbol===symbol && position.side==="long" ? quantity(position.qty) : -1n;
  const matched = matchingOrders && net >= 0n && positionQty === net;
  return {matched,net,fills:Array.from(unique.values(),record=>record.fill),
    flat:matched && net===0n && orders.every(order=>terminal.has(order.status))};
}

// Persist an intent before its first submission. Resume by client ID if submission is uncertain.
export async function submitIntent({intent,ledger,broker}) {
  const {state} = await ledger.claim(intent);
  const existing = await broker.findByClientId(intent.client_order_id);
  if (existing) {
    if (existing.client_order_id!==intent.client_order_id || existing.symbol!==intent.symbol ||
        existing.side!==intent.side) throw Error("Existing broker order does not match the intent.");
    await ledger.acknowledge(intent.client_order_id,existing.id);
    return existing;
  }
  if (state !== "claimed") throw Error("Prior submission unresolved. Review the broker before any retry.");
  const order = await broker.submit(intent);
  if (!order?.id || order.client_order_id!==intent.client_order_id || order.symbol!==intent.symbol ||
      order.side!==intent.side) throw Error("Broker submission response did not match the intent.");
  await ledger.acknowledge(intent.client_order_id,order.id);
  return order;
}

export function planExit({session, now, symbol, orders, activities, position}) {
  if (!(now >= time(session.exitAt) && now < time(session.close))) return {action:"wait"};
  const entry = orders.find(order=>order.side==="buy");
  if (entry && !terminal.has(entry.status)) return {action:"cancel-entry",orderId:entry.id};
  const state = reconcileFills({orders,activities,position,symbol});
  if (!state.matched) return {action:"pause"};
  if (state.flat) return {action:"complete"};
  if (orders.some(order=>order.side==="sell")) return {action:"review-existing-exit"};
  if (state.net===0n) return {action:"wait"};
  return {action:"sell",intent:{
    client_order_id:"lm-c-"+session.date+"-out",symbol,side:"sell",
    type:"market",time_in_force:"day",qty:exactShares(state.net)
  }};
}
