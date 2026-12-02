export function createPaperLedger(db) {
  if (!db?.prepare || !db?.batch) throw Error("Paper ledger database is unavailable.");
  const sql = (statement, ...args) => db.prepare(statement).bind(...args);

  return {
    async decision(date) {
      const row = await sql(
        "SELECT session_date,book,side,symbol,recorded_at,evidence_json FROM paper_sessions WHERE session_date=?",
        date
      ).first();
      if (!row) return null;
      const evidence = JSON.parse(row.evidence_json);
      return {
        date:row.session_date,book:row.book,side:row.side,symbol:row.symbol,
        recordedAt:row.recorded_at,decisionAt:evidence.decisionAt,researchApproved:evidence.researchApproved === true
      };
    },

    async recordSnapshot({date, orders, activities}) {
      const orderIds = new Set(orders.map(order => order.id));
      for (const order of orders) {
        const leg = order.side === "buy" ? "in" : order.side === "sell" ? "out" : "";
        if (!leg || !order.id || order.client_order_id !== "lm-c-" + date + "-" + leg) {
          throw Error("Order does not belong to this paper session.");
        }
        const intent = await sql(
          "SELECT body_json,broker_order_id FROM paper_intents WHERE session_date=? AND client_order_id=?",
          date,order.client_order_id
        ).first();
        if (!intent || JSON.parse(intent.body_json).symbol !== order.symbol ||
            (intent.broker_order_id != null && intent.broker_order_id !== order.id)) {
          throw Error("Broker order does not match a persisted intent.");
        }
      }
      const statements = orders.map(order => sql(
        "UPDATE paper_intents SET broker_order_id=? WHERE client_order_id=? AND (broker_order_id IS NULL OR broker_order_id=?)",
        order.id,order.client_order_id,order.id
      ));
      for (const fill of activities) {
        const order = orders.find(item => item.id === fill.order_id);
        if (!orderIds.has(fill.order_id) || order.side !== fill.side || order.symbol !== fill.symbol ||
            typeof fill.id !== "string" || !fill.id || !(Number(fill.qty) > 0) ||
            !(Number(fill.price) > 0) || !Number.isFinite(Date.parse(fill.transaction_time))) {
          throw Error("Invalid broker fill.");
        }
        statements.push(sql(
          "INSERT INTO paper_fills(broker_activity_id,broker_order_id,side,quantity,price,executed_at) VALUES(?,?,?,?,?,?) " +
          "ON CONFLICT(broker_activity_id) DO UPDATE SET quantity=NULL WHERE " +
          "broker_order_id<>excluded.broker_order_id OR side<>excluded.side OR quantity<>excluded.quantity " +
          "OR price<>excluded.price OR executed_at<>excluded.executed_at",
          fill.id,fill.order_id,fill.side,String(fill.qty),String(fill.price),fill.transaction_time
        ));
      }
      if (statements.length) await db.batch(statements);
    },

    async claim(intent) {
      const match = /^lm-c-(\d{4}-\d\d-\d\d)-(in|out)$/.exec(intent.client_order_id);
      if (!match || intent.side !== (match[2] === "in" ? "buy" : "sell")) throw Error("Invalid order intent.");
      const body = JSON.stringify(Object.fromEntries(Object.entries(intent).sort(([a],[b])=>a.localeCompare(b))));
      const insert = await sql(
        "INSERT INTO paper_intents(client_order_id,session_date,side,body_json,created_at) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
        intent.client_order_id,match[1],intent.side,body,new Date().toISOString()
      ).run();
      if (insert.meta.changes === 1) return {state:"claimed"};
      const existing = await sql("SELECT body_json FROM paper_intents WHERE client_order_id=?",intent.client_order_id).first();
      if (existing?.body_json !== body) throw Error("Existing paper intent conflicts with the requested order.");
      return {state:"existing"};
    },

    async acknowledge(clientId, brokerId) {
      const update = await sql(
        "UPDATE paper_intents SET broker_order_id=? WHERE client_order_id=? AND (broker_order_id IS NULL OR broker_order_id=?)",
        brokerId,clientId,brokerId
      ).run();
      if (update.meta.changes !== 1) throw Error("Cannot match broker order to the paper ledger.");
    }
  };
}
