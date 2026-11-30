const validNumber = value => typeof value === "number" && Number.isFinite(value);
const timestamp = value => typeof value === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) ? Date.parse(value) : NaN;

export function rankCandidates(snapshot) {
  const cutoff = timestamp(snapshot?.decisionAt);
  if (!Number.isFinite(cutoff) || !Array.isArray(snapshot.candidates)) {
    throw new Error("Provide a decisionAt timestamp with timezone and a candidates array.");
  }
  const seen = new Set();
  return snapshot.candidates.map(candidate => {
    const c = candidate ?? {};
    const symbol = typeof c.symbol === "string" ? c.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol) || seen.has(symbol)) {
      throw new Error("Each candidate needs a valid, unique ticker.");
    }
    seen.add(symbol);
    const reasons = [];
    const quoteTime = timestamp(c.quoteAt);
    const sourceTime = timestamp(c.sourceAt);
    if (!["NYSE", "NASDAQ", "NYSE American", "Cboe BZX"].includes(c.exchange)) reasons.push("Exchange not eligible");
    if (!validNumber(c.price) || c.price < 2) reasons.push("Price below floor or unavailable");
    if (!validNumber(c.avgDailyDollarVolume) || c.avgDailyDollarVolume < 5000000) reasons.push("Insufficient verified liquidity");
    if (!validNumber(c.spreadBps) || c.spreadBps < 0 || c.spreadBps > 20) reasons.push("Spread too wide or unavailable");
    if (!Number.isFinite(quoteTime) || quoteTime > cutoff || cutoff - quoteTime > 300000) reasons.push("Quote outside the cutoff window");
    if (c.sourceVerified !== true || typeof c.sourceUrl !== "string" || !/^https:\/\/[^\s]+$/i.test(c.sourceUrl) || !Number.isFinite(sourceTime) || sourceTime > cutoff) reasons.push("Source evidence unverified or unavailable at cutoff");
    if (c.riskReviewComplete !== true || !Array.isArray(c.riskFlags) || c.riskFlags.length) reasons.push("Risk review incomplete or flagged");
    if (!validNumber(c.expectedGrossBps) || c.forecastValidated !== true || typeof c.forecastMethod !== "string" || !c.forecastMethod.trim()) reasons.push("Forecast evidence incomplete");
    const costs = validNumber(c.spreadBps) && c.spreadBps >= 0 ? c.spreadBps + 10 : null;
    const net = costs !== null && validNumber(c.expectedGrossBps) ? c.expectedGrossBps - costs : null;
    if (net !== null && c.expectedGrossBps <= costs * 2) reasons.push("Edge disappears under higher costs");
    return { symbol, sector: typeof c.sector === "string" ? c.sector : "Unspecified", net, reasons };
  }).sort((a, b) => Number(Boolean(a.reasons.length)) - Number(Boolean(b.reasons.length)) ||
    (b.net ?? -Infinity) - (a.net ?? -Infinity) || a.symbol.localeCompare(b.symbol));
}

if (typeof document !== "undefined") {
  const input = document.getElementById("research-file");
  const rows = document.getElementById("screen-rows");
  const status = document.getElementById("screen-status");
  input.addEventListener("change", async () => {
    const file = input.files[0];
    if (!file) return;
    rows.replaceChildren();
    try {
      const result = rankCandidates(JSON.parse(await file.text()));
      const eligible = result.filter(candidate => !candidate.reasons.length);
      status.textContent = eligible.length
        ? eligible[0].symbol + " leads the supplied snapshot. " + eligible.length + " of " + result.length + " candidates passed. Research result only."
        : "Stay in cash. None of " + result.length + " candidates passed.";
      for (const candidate of result) {
        const row = rows.insertRow();
        const diagnosis = candidate.reasons.join(" · ") || (candidate === eligible[0] ? "Top qualifying candidate" : "Eligible");
        const estimate = candidate.net === null ? "Unavailable" : candidate.net.toFixed(1) + " bps";
        for (const value of [candidate.symbol, candidate.sector, estimate, diagnosis]) {
          row.insertCell().textContent = value;
        }
      }
    } catch (error) {
      status.textContent = "Snapshot rejected. " + error.message;
    }
  });
}
