const noStore = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"};
const reply = (body,status=200) => Response.json(body,{status,headers:noStore});
const datePattern = /^\d{4}-\d\d-\d\d$/;
const symbolPattern = /^[A-Z][A-Z0-9.-]{0,9}$/;
const operations = new Set(["decision","claim","acknowledge","snapshot"]);

async function authorized(request, secret) {
  const token = request.headers.get("Authorization")?.match(/^Bearer ([\w-]{43,128})$/)?.[1];
  if (typeof secret !== "string" || !/^[\w-]{43,128}$/.test(secret) || !token) return false;
  const encode = value => new TextEncoder().encode(value);
  const [a,b] = await Promise.all([token,secret].map(value=>crypto.subtle.digest("SHA-256",encode(value))));
  return new Uint8Array(a).reduce((diff,byte,index)=>diff | (byte ^ new Uint8Array(b)[index]),0) === 0;
}

async function limitedJson(request) {
  const reader = request.body?.getReader();
  if (!reader) throw Error("Body required");
  let size = 0, text = "";
  const decoder = new TextDecoder("utf-8",{fatal:true});
  try {
    for (;;) {
      const {value,done} = await reader.read();
      if (done) return JSON.parse(text + decoder.decode());
      size += value.byteLength;
      if (size > 65536) throw Error("Body too large");
      text += decoder.decode(value,{stream:true});
    }
  } finally { await reader.cancel(); }
}

export async function paperLedgerApi(request,env,operation, now = Date.now()) {
  if (operation !== "publish" && !operations.has(operation)) return reply({error:"Unknown operation"},404);
  if (request.method !== "POST") return reply({error:"Use POST"},405);
  const secret = operation === "publish" ? env.PAPER_PUBLISHER_TOKEN : env.PAPER_RUNNER_TOKEN;
  if (!await authorized(request,secret)) return reply({error:"Unauthorized"},401);
  let body;
  try { body = await limitedJson(request); } catch { return reply({error:"Invalid request body"},400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return reply({error:"Invalid request body"},400);
  if (!env.DB) return reply({error:"Ledger unavailable"},503);
  try {
    const ledger = createPaperLedger(env.DB);
    if (operation === "publish") {
      const parts = new Intl.DateTimeFormat("en-CA",{
        timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"
      }).formatToParts(now);
      const get = key=>parts.find(part=>part.type===key)?.value;
      const date = get("year")+"-"+get("month")+"-"+get("day");
      const cutoffPassed = (Number(get("hour"))*60 + Number(get("minute"))) >= 9*60+30;
      if (body.date !== date || cutoffPassed || body.book !== "C" || !["buy","cash"].includes(body.side)) {
        return reply({error:"Invalid session or entry window already open"},400);
      }
      const expectedCutoff = `${date}T09:20:00`;
      const cutoff = Date.parse(body.decisionAt);
      const localCutoff = Number.isFinite(cutoff) ? new Intl.DateTimeFormat("sv-SE", {
        timeZone:"America/New_York",dateStyle:"short",timeStyle:"medium"
      }).format(cutoff).replace(" ","T") : null;
      if (localCutoff !== expectedCutoff || cutoff > now) return reply({error:"Invalid research cutoff"},400);
      if (body.side === "buy" && (!symbolPattern.test(body.symbol ?? "") ||
          body.researchApproved !== true || typeof body.sourceUrl !== "string" ||
          !body.sourceUrl.startsWith("https://") || !(body.netBps>0) || typeof body.forecastMethod !== "string" ||
          !body.forecastMethod.trim() || !Number.isFinite(Date.parse(body.sourceAt)) ||
          Date.parse(body.sourceAt)>cutoff)) return reply({error:"Qualified evidence is required"},400);
      const evidence = JSON.stringify(body);
      const result = await env.DB.prepare(
        "INSERT INTO paper_sessions(session_date,book,side,symbol,recorded_at,evidence_json) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING"
      ).bind(date,"C",body.side,body.side==="buy"?body.symbol:null,new Date(now).toISOString(),evidence).run();
      if (result.meta.changes === 1) return reply({status:"recorded",date},201);
      const existing = await env.DB.prepare("SELECT evidence_json FROM paper_sessions WHERE session_date=?").bind(date).first();
      return existing?.evidence_json === evidence ? reply({status:"already-recorded",date}) :
        reply({error:"A different decision is already recorded"},409);
    }
    if (operation === "decision") {
      if (!datePattern.test(body.date ?? "")) return reply({error:"Invalid date"},400);
      return reply({decision:await ledger.decision(body.date)});
    }
    if (operation === "claim") {
      if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(body.symbol ?? "") || body.type !== "market" ||
          body.time_in_force !== "day" ||
          (body.side === "buy" ? body.notional !== "5.00" || "qty" in body
            : body.side !== "sell" || !/^\d+\.\d{9}$/.test(body.qty ?? "") || !(Number(body.qty)>0) || "notional" in body)) {
        return reply({error:"Invalid paper intent"},400);
      }
      return reply(await ledger.claim(body));
    }
    if (operation === "acknowledge") {
      if (typeof body.clientId !== "string" || typeof body.brokerId !== "string" || !body.brokerId) return reply({error:"Invalid order IDs"},400);
      await ledger.acknowledge(body.clientId,body.brokerId);
    } else {
      if (!datePattern.test(body.date ?? "") || !Array.isArray(body.orders) || !Array.isArray(body.activities)) return reply({error:"Invalid snapshot"},400);
      await ledger.recordSnapshot(body);
    }
    return reply({status:"recorded"});
  } catch {
    return reply({error:"Ledger operation could not be completed"},409);
  }
}
