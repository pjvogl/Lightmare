import {makePaperBroker} from "./alpaca-paper-broker.mjs";
import {remotePaperLedger} from "./paper-ledger-client.mjs";
import {paperTick} from "./paper-portfolio-tick.mjs";

const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone:"America/New_York", year:"numeric", month:"2-digit", day:"2-digit", timeZoneName:"longOffset"
});
const minute = 60_000;

function easternDate(now) {
  const parts = Object.fromEntries(eastern.formatToParts(now).map(({type,value})=>[type,value]));
  return {date:parts.year+"-"+parts.month+"-"+parts.day,offset:parts.timeZoneName.replace("GMT","")};
}

async function main() {
  const {ALPACA_PAPER_KEY_ID:key, ALPACA_PAPER_SECRET_KEY:secret,
    PAPER_RUNNER_TOKEN:token, LIGHTMARE_SITE_ACCESS:siteAccess} = process.env;
  const broker = makePaperBroker({key,secret});
  const ledger = remotePaperLedger({token,siteAccess});
  const {date,offset} = easternDate(Date.now());

  if (process.argv.length === 2) {
    const [account] = await Promise.all([broker.account(),ledger.decision(date)]);
    if (account.status !== "ACTIVE" || account.trading_blocked !== false) throw Error("Paper account is unavailable for orders.");
    console.log("Alpaca Paper and private ledger read checks passed.");
    return;
  }
  if (process.argv.length !== 3 || process.argv[2] !== "--paper-tick") throw Error("Unknown runner argument.");
  const response = await fetch("https://paper-api.alpaca.markets/v2/calendar?"+new URLSearchParams({start:date,end:date}),{
    headers:{"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret},
    redirect:"error",signal:AbortSignal.timeout(8000)
  });
  if (!response.ok) throw Error("Alpaca calendar request failed with HTTP "+response.status+".");
  const days = await response.json();
  if (!Array.isArray(days) || days.length > 1) throw Error("Invalid exchange calendar response.");
  if (!days.length) {
    console.log("No exchange session.");
    return;
  }
  const day = days[0];
  if (day.date !== date || !/^\d{2}:\d{2}$/.test(day.open) || !/^\d{2}:\d{2}$/.test(day.close)) {
    throw Error("Invalid exchange calendar session.");
  }
  const dateTime = time=>Date.parse(date+"T"+time+":00"+offset);
  const open = dateTime(day.open);
  const close = dateTime(day.close);
  const cutoff = dateTime("09:20");
  if (!(cutoff < open && open+20*minute < close)) throw Error("Invalid market hours.");
  const iso = timestamp=>new Date(timestamp).toISOString();
  const result = await paperTick({session:{
    date, cutoff:iso(cutoff), open:iso(open), entryDeadline:iso(open+10*minute),
    exitAt:iso(close-10*minute), close:iso(close)
  },ledger,broker});
  if (["pause","review-existing-exit"].includes(result.status)) throw Error("Paper reconciliation requires review.");
  console.log("Paper session status: "+result.status);
}

main().catch(error=>{
  console.error(error.message);
  process.exitCode = 1;
});
