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
        recordedAt:row.recorded_at,researchApproved:evidence.researchApproved === true
      };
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
