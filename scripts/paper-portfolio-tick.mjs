import {planEntry, planExit, reconcileFills, submitIntent} from "./paper-portfolio.mjs";

export async function paperTick({session,ledger,broker,now = Date.now()}) {
  const decision = await ledger.decision(session.date);
  if (!decision || decision.side === "cash") return {status:"cash"};
  const {symbol} = decision;
  const prefix = "lm-c-" + session.date;
  const [entry, exit, position] = await Promise.all([
    broker.findByClientId(prefix+"-in"), broker.findByClientId(prefix+"-out"), broker.position(symbol)
  ]);

  if (!entry) {
    if (exit || position) throw Error("Broker shows an exit or position without the recorded entry.");
    if (!(now >= Date.parse(session.open) && now < Date.parse(session.entryDeadline))) return {status:"outside-entry-window"};
    const [clock, account, asset, quote, orders] = await Promise.all([
      broker.clock(), broker.account(), broker.asset(symbol), broker.quote(symbol), broker.openOrders()
    ]);
    if (clock?.is_open !== true || !Array.isArray(orders) || orders.length) return {status:"entry-blocked"};
    const intent = planEntry({session,decision,account,asset,quote,now});
    if (!intent) return {status:"cash"};
    await submitIntent({intent,ledger,broker});
    return {status:"entry-submitted"};
  }

  const orders = exit ? [entry,exit] : [entry];
  const activities = (await Promise.all(orders.map(order=>broker.fillsForOrder(order.id)))).flat();
  await ledger.recordSnapshot({date:session.date,orders,activities});
  const state = reconcileFills({orders,activities,position,symbol});
  if (state.flat) return {status:"reconciled-flat"};
  const next = planExit({session,now,symbol,orders,activities,position});
  if (next.action === "cancel-entry") {
    const clock = await broker.clock();
    if (clock?.is_open !== true) throw Error("Market closed before entry cancellation was confirmed.");
    await broker.cancel(next.orderId);
    return {status:"entry-cancel-requested"};
  }
  if (next.action === "sell") {
    const clock = await broker.clock();
    if (clock?.is_open !== true) throw Error("Market closed before exit was submitted.");
    await submitIntent({intent:next.intent,ledger,broker});
    return {status:"exit-submitted"};
  }
  if (now >= Date.parse(session.close)) throw Error("Session closed with an unreconciled paper order or position.");
  return {status:next.action};
}
