import {readFileSync} from "node:fs";
import {rankCandidates} from "../dist/research.mjs";

export function buildDecision(snapshot) {
  const {date,decisionAt,books,catalysts} = snapshot;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(decisionAt)) ||
      !Array.isArray(catalysts) || !books || !["A","B","C"].every(book=>
        books[book] === null || /^[A-Z][A-Z0-9.-]{0,9}$/.test(books[book] ?? "")
      ) || ["B","C"].some(book=>books[book] !== null && books[book] !== books.A)) {
    throw Error("Invalid premarket decision snapshot.");
  }
  const actual = new Intl.DateTimeFormat("sv-SE",{timeZone:"America/New_York",year:"numeric",
    month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"})
    .format(new Date(decisionAt));
  if (actual !== date+" 09:20:00") throw Error("Decision must use the 9:20 a.m. Eastern cutoff.");
  const cash = {date,decisionAt,book:"C",side:"cash",symbol:null};
  if (!books.C) return cash;
  const matches = catalysts.filter(row=>row.symbol === books.C);
  if (matches.length !== 1) throw Error("Book C must have one matching catalyst.");
  const candidate = matches[0];
  const {bid,ask} = candidate;
  if (candidate.fractionable !== true || !Number.isFinite(bid) || !Number.isFinite(ask) || bid < 2 || ask < bid) return cash;
  const spreadBps = (ask-bid)*20000/(ask+bid);
  const [result] = rankCandidates({decisionAt,candidates:[{...candidate,price:bid,spreadBps}]});
  if (result.reasons.length) return cash;
  return {date,decisionAt,book:"C",side:"buy",symbol:books.C,researchApproved:true,
    sourceUrl:candidate.sourceUrl,sourceAt:candidate.sourceAt,forecastMethod:candidate.forecastMethod,
    netBps:candidate.expectedGrossBps-2*(spreadBps+10),evidence:candidate};
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file:").href) {
  try {
    const decision = buildDecision(JSON.parse(readFileSync(0,"utf8")));
    if (process.argv[2] === "--preview") {
      console.log(JSON.stringify(decision));
    } else {
      if (process.argv.length !== 2) throw Error("Unknown publisher argument.");
      const {PAPER_PUBLISHER_TOKEN:token,LIGHTMARE_SITE_ACCESS:access} = process.env;
      if (!token || !access) throw Error("Private publisher credentials are required.");
      const response = await fetch("https://lightmare.pjvogl3.chatgpt.site/api/paper-ledger/publish",{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:"Bearer "+token,
        "OAI-Sites-Authorization":"Bearer "+access},body:JSON.stringify(decision),
        redirect:"error",signal:AbortSignal.timeout(8000)
      });
      if (!response.ok) throw Error("Decision publication failed with HTTP "+response.status+".");
      const result = await response.json();
      if (!["recorded","already-recorded"].includes(result.status) || result.date !== decision.date) {
        throw Error("Publication acknowledgement did not match this decision.");
      }
      console.log("Private paper decision "+result.status+".");
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
