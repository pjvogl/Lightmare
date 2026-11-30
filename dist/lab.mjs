const key = "lightmare-forward-journal-v1";
const byId = id => document.getElementById(id);
const usd = value => new Intl.NumberFormat("en-US", {style:"currency",currency:"USD",maximumFractionDigits:4}).format(value);
const number = value => typeof value === "number" && Number.isFinite(value);
const positive = value => number(value) && value > 0;
const iso = value => typeof value === "string" && /T.*(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const labels = ["A","B","C"];
const eastern = new Intl.DateTimeFormat("en-CA", {
  timeZone:"America/New_York", year:"numeric", month:"2-digit", day:"2-digit"
});
const ticker = value => typeof value === "string" && /^[A-Z][A-Z0-9.-]{0,9}$/.test(value);

export function validateSession(session) {
  if (!iso(session?.decisionAt) || eastern.format(Date.parse(session.decisionAt)) !== session.date ||
      !Array.isArray(session.catalysts) || !labels.every(book => session.books?.[book] === null || ticker(session.books?.[book]))) {
    throw Error("Each session needs a date, zoned decision timestamp, catalysts, and all three book decisions.");
  }
  const cutoff = Date.parse(session.decisionAt);
  if (session.catalysts.some(item => !ticker(item?.symbol) ||
      (item.sourceAt != null && (!iso(item.sourceAt) || Date.parse(item.sourceAt) > cutoff)) ||
      (item.quoteAt != null && (!iso(item.quoteAt) || Date.parse(item.quoteAt) > cutoff)) ||
      ((item.bid != null || item.ask != null) && (!positive(item.bid) || !positive(item.ask) ||
        item.ask < item.bid || !iso(item.quoteAt))))) throw Error("Invalid quote, ticker, or source timestamp.");
  if (new Set(session.catalysts.map(item => item.symbol)).size !== session.catalysts.length) throw Error("Duplicate catalyst symbol.");
  if (labels.some(book => session.books[book] && !session.catalysts.some(item => item.symbol === session.books[book]))) {
    throw Error("Each trade must reference a documented ticker.");
  }
  if (["B","C"].some(book => session.books[book] !== null && session.books[book] !== session.books.A)) throw Error("News filters may only veto the baseline.");
  return session;
}

function decisionRecord(session) {
  return JSON.stringify([session.decisionAt, ...labels.map(book => session.books[book]),
    session.catalysts.map(({open, close, outcomeSource, ...evidence}) => evidence)]);
}

export function mergeSessions(existing, incoming) {
  const updated = new Map(existing.map(s => [s.date,s]));
  for (const input of incoming) {
    const session = validateSession(input);
    const prior = updated.get(session.date);
    if (prior && decisionRecord(prior) !== decisionRecord(session)) throw Error("An existing decision record cannot be rewritten.");
    if (prior) {
      for (const field of ["open","close","outcomeSource"]) {
        for (const [index, item] of prior.catalysts.entries()) {
          if (item[field] != null && item[field] !== session.catalysts[index][field]) throw Error("A settled price or source cannot be rewritten.");
        }
      }
    }
    updated.set(session.date,session);
  }
  return Array.from(updated.values()).sort((a,b) => a.date.localeCompare(b.date));
}

export function paperResult(item, budget, fractional = false, minimum = 1) {
  if (!item || !positive(item.open) || !positive(item.close) || !item.outcomeSource) return null;
  if (!positive(item.bid) || !positive(item.ask) || item.ask < item.bid) return null;
  const halfSpread = (item.ask - item.bid) / (item.ask + item.bid);
  const impact = halfSpread + 0.0005;
  const entry = item.open * (1 + impact);
  const exit = item.close * (1 - impact);
  if (!positive(exit) || !positive(budget) || !positive(minimum) || budget < minimum) return null;
  if (fractional && item.fractionable !== true && item.fractionable !== false) return null;
  const canFraction = fractional && item.fractionable === true;
  const shares = canFraction ? Math.floor(budget / entry * 1e6) / 1e6 : Math.floor(budget / entry);
  if (shares <= 0 || shares * entry + 0.00001 < minimum) return null;
  return shares * (exit - entry);
}

if (typeof document !== "undefined") {
  const status = byId("lab-status");
  let journal = [];
  try { journal = JSON.parse(localStorage.getItem(key) || "[]"); } catch { status.textContent = "Saved journal could not be read."; }

  function addRow(target, cells) {
    const row = target.insertRow();
    for (const value of cells) row.insertCell().textContent = value;
  }

  function render() {
    const budget = Number(byId("lab-budget").value);
    const min = Number(byId("lab-minimum").value);
    const scores = Object.fromEntries(labels.map(book => [book,{pnl:0,trades:0,pending:0}]));
    let shadow = 0, shadowCount = 0, disagreements = 0, aiVsBaseline = 0, aiVsHeadline = 0;
    byId("lab-sessions").replaceChildren();
    byId("lab-catalysts").replaceChildren();
    for (const session of journal) {
      const candidate = book => session.catalysts.find(c => c.symbol === session.books[book]);
      const result = book => session.books[book] ? paperResult(candidate(book),1000) : 0;
      for (const book of labels) {
        if (!session.books[book]) continue;
        const pnl = result(book);
        if (pnl === null) scores[book].pending++;
        else { scores[book].pnl += pnl; scores[book].trades++; }
      }
      const differed = session.books.A !== session.books.C;
      disagreements += Number(differed);
      const base = result("A"), ai = result("C"), headline = result("B");
      if (ai !== null && base !== null) aiVsBaseline += ai - base;
      if (ai !== null && headline !== null) aiVsHeadline += ai - headline;
      const small = session.books.C ? paperResult(candidate("C"),budget,true,min) : 0;
      if (small !== null && session.books.C) { shadow += small; shadowCount++; }
      const gross = item => positive(item?.open) && positive(item?.close) && item.outcomeSource
        ? ((item.close / item.open - 1) * 100).toFixed(2) + "%" : "Unavailable";
      addRow(byId("lab-sessions"),[session.date,labels.map(book => session.books[book] ?? "Cash").join(" / "),
        differed ? (base === null || ai === null ? "Veto · awaiting outcome" : "Veto · " + usd(ai - base)) : "Same decision",
        gross(candidate("A")),small === null ? "Pending or ineligible" : usd(small)]);
      for (const item of session.catalysts) {
        const quote = positive(item.bid) && positive(item.ask) ? usd(item.bid) + " / " + usd(item.ask) + " · " + item.quoteAt : "Unavailable";
        addRow(byId("lab-catalysts"),[item.symbol + (item.scout ? " · Scout" : ""),
          [item.sector,item.catalystType,item.surprise].filter(Boolean).join(" · "),
          [item.disposition,item.risk,item.sourceUrl,item.sourceAt].filter(Boolean).join(" · ") || "Evidence pending",
          quote, [positive(item.preNewsPrice) && positive(item.bid) && positive(item.ask)
            ? "Before news to quote " + ((((item.bid + item.ask) / 2) / item.preNewsPrice - 1) * 100).toFixed(2) + "%" : null,
            "Open to close " + gross(item)].filter(Boolean).join(" · ")]);
      }
    }
    byId("lab-books").replaceChildren(...labels.map(book => {
      const card = document.createElement("article");
      for (const [tag,value] of [["span","Book " + book],["strong",usd(scores[book].pnl)],["small",scores[book].trades + " settled · " + scores[book].pending + " pending"]]) {
        const field = document.createElement(tag);
        field.textContent = value;
        card.append(field);
      }
      return card;
    }));
    byId("lab-shadow").textContent = journal.length + " sessions · " + disagreements + " AI vetoes · " + shadowCount +
      " settled shadow trades · " + usd(shadow) + " net at " + usd(budget) + " per eligible order. Fractional eligibility must be verified. " +
      "On matched outcomes, C vs A: " + usd(aiVsBaseline) + " · C vs B: " + usd(aiVsHeadline) + ".";
  }

  byId("lab-import").addEventListener("change", async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const next = mergeSessions(journal, Array.isArray(data) ? data : [data]);
      localStorage.setItem(key,JSON.stringify(next));
      journal = next;
      render();
      status.textContent = journal.length + " sessions saved in this browser.";
    } catch (error) { status.textContent = error.message; }
    event.target.value = "";
  });
  for(const id of ["lab-budget","lab-minimum"]) byId(id).addEventListener("change",render);
  byId("lab-export").onclick = () => {
    const href = URL.createObjectURL(new Blob([JSON.stringify(journal,null,2)],{type:"application/json"}));
    const link = document.createElement("a");
    link.href = href;
    link.download = "lightmare-paper-journal.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(href),1000);
  };
  render();
}
