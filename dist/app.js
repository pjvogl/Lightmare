"use strict";

const quotes = {
  AAPL: { exchange: "NASDAQ", name: "Apple", prices: [342.56, 349.08, 354.07, 355.58, 358.54] },
  MSFT: { exchange: "NASDAQ", name: "Microsoft", prices: [484.52, 492.50, 496.13, 489.93, 492.85] },
  NVDA: { exchange: "NASDAQ", name: "NVIDIA", prices: [125.53, 165.05, 155.38, 149.30, 150.49] }
};
const sessions = ["Nov 20", "Nov 23", "Nov 24", "Nov 25", "Nov 27"];
const agents = [
  ["news", "≋", "News analyst", "Replay reviewed", "Verify release timestamps and identify market-moving surprises.", "Apple’s Black Friday promotion was already public before the eligible news window. No veto was recorded."],
  ["research", "⟐", "Quant research", "Replay complete", "Compare trade candidates across sectors, verify costs and risk, and publish reasons for each decision.", "Three initial replays used a fixed universe. The cross-sector screen now accepts research snapshots."],
  ["scout", "⌁", "Low-price scout", "Awaiting scan", "Reports to Quant research. Tracks speculative low-priced stocks across tech, farming, energy and entertainment.", "Watchlist criteria: verified catalyst, sufficient trading volume, acceptable spread, and a check for dilution or reverse splits."],
  ["portfolio", "◇", "Portfolio manager", "Replay complete", "Apply the approved strategy and log trade or cash decisions.", "Apple qualified on Nov 27. All three books took the same paper position."],
  ["risk", "⊡", "Risk & execution", "Replay priced", "Apply position limits, simulated execution costs, and the session-close exit.", "Two AAPL shares on Nov 27. The modeled round trip cost about $0.72. The intraday loss trigger is pending data integration."],
  ["review", "◎", "Independent review", "Self-check logged", "Check for future data, unrealistic fills, and changes to the strategy.", "Pricing and timestamps received a self-check. An independent run and forward collection are pending."]
];
const scoutNotes = {
  Technology: "Look for a verified contract, product launch, or customer adoption update. Check dependence on a single customer.",
  Farming: "Check crop, input-price, subsidy, or equipment demand catalysts against company exposure and filing dates.",
  Energy: "Confirm project milestones or offtake deals. Review financing needs, debt maturity, and commodity sensitivity.",
  Entertainment: "Separate audience metrics and release buzz from actual revenue, licensing contracts, and cash flow."
};
const books = {
  A: "Price and volume baseline.",
  B: "Baseline with a simple headline veto. A scored news comparison is still pending.",
  C: "Baseline with an AI news veto. No qualifying news changed the replay decisions."
};
const records = [
  ["Nov 27, 2026", "Buy AAPL · 2 shares", "Only stock to pass the screen. Up after entry, but costs exceeded the gain.", "−$0.06"],
  ["Nov 25, 2026", "Stay in cash", "No stock met both the gain and volume requirements.", "$0.00"],
  ["Nov 24, 2026", "Buy NVDA · 6 shares", "Prior-session momentum and volume both qualified.", "−$23.26"]
];
const byId = id => document.getElementById(id);
const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
let symbol = "AAPL";
let view = "replay";
let selectedAgent = "research";

function drawChart() {
  const canvas = byId("chart");
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = window.devicePixelRatio || 1;
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  const prices = quotes[symbol].prices;
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  const points = prices.map((price, index) => [
    14 + index * (width - 62) / (prices.length - 1),
    20 + (high - price) / (high - low) * (height - 54)
  ]);
  ctx.font = "11px monospace";
  ctx.textAlign = "right";
  for (let i = 0; i < 5; i++) {
    const y = 20 + i * (height - 54) / 4;
    ctx.strokeStyle = "#203340";
    ctx.beginPath();
    ctx.moveTo(10, y);
    ctx.lineTo(width - 42, y);
    ctx.stroke();
    ctx.fillStyle = "#9aafbd";
    ctx.fillText((high - i * (high - low) / 4).toFixed(0), width - 5, y + 4);
  }
  const gradient = ctx.createLinearGradient(0, 0, 0, height);
  gradient.addColorStop(0, "#59e8ff55");
  gradient.addColorStop(1, "#59e8ff00");
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    points.slice(1).forEach(point => ctx.lineTo(...point));
  };
  trace();
  ctx.lineTo(points.at(-1)[0], height - 18);
  ctx.lineTo(points[0][0], height - 18);
  ctx.fillStyle = gradient;
  ctx.fill();
  trace();
  ctx.strokeStyle = "#59e8ff";
  ctx.lineWidth = 2;
  ctx.stroke();
  points.forEach(([x, y]) => {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, 2 * Math.PI);
    ctx.fillStyle = "#a9f4ff";
    ctx.fill();
  });
}

function renderMarket() {
  const { exchange, name, prices } = quotes[symbol];
  document.querySelectorAll("[data-symbol]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.symbol === symbol)));
  document.querySelectorAll("[data-view]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.view === view)));
  byId("replay").hidden = view !== "replay";
  byId("feed").hidden = view !== "feed";
  if (view === "replay") {
    const change = (prices.at(-1) / prices.at(-2) - 1) * 100;
    byId("quote").textContent = money.format(prices.at(-1));
    byId("move").textContent = (change >= 0 ? "+" : "") + change.toFixed(2) + "%";
    byId("move").className = change >= 0 ? "mint" : "loss";
    byId("chart").setAttribute("aria-label", name + " closing prices. " +
      prices.map((price, index) => sessions[index] + " " + money.format(price)).join("; "));
    drawChart();
    return;
  }
  const container = document.createElement("div");
  container.className = "tradingview-widget-container";
  container.style.height = "100%";
  const slot = document.createElement("div");
  slot.className = "tradingview-widget-container__widget";
  slot.style.height = "100%";
  const script = document.createElement("script");
  script.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";
  script.async = true;
  script.textContent = JSON.stringify({
    symbol: exchange + ":" + symbol, autosize: true, theme: "dark", interval: "5",
    timezone: "America/New_York", locale: "en", style: "1",
    hide_side_toolbar: true, allow_symbol_change: false,
    backgroundColor: "#0c131c", gridColor: "#203340"
  });
  const provider = byId("provider");
  provider.href = "https://www.tradingview.com/symbols/" + exchange + "-" + symbol + "/";
  container.append(slot, script);
  byId("widget").replaceChildren(container);
  script.onerror = () => { slot.textContent = "Embedded feed unavailable. Open the provider chart below."; };
}

function inspectAgent(id) {
  selectedAgent = id;
  const [, , name, , task, note] = agents.find(agent => agent[0] === id);
  document.querySelectorAll("[data-agent]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.agent === id)));
  byId("inspection").innerHTML = "<strong>" + name + "</strong><p>" + task + "</p><p>" + note + "</p>";
  if (id === "scout") {
    const select = document.createElement("select");
    select.setAttribute("aria-label", "Scout research sector");
    Object.keys(scoutNotes).forEach(sector => select.add(new Option(sector, sector)));
    const detail = document.createElement("p");
    const displaySector = () => { detail.textContent = scoutNotes[select.value]; };
    select.addEventListener("change", displaySector);
    displaySector();
    byId("inspection").append(select, detail);
  }
}

function showBook(id) {
  document.querySelectorAll("[data-book]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.book === id)));
  byId("book-info").textContent = books[id];
  byId("trades").innerHTML = records.map(row => "<tr>" + row.map(
    (value, index) => "<td" + (index === 3 && value.startsWith("−") ? ' class="loss"' : "") + ">" + value + "</td>"
  ).join("") + "</tr>").join("");
}

byId("symbols").innerHTML = Object.keys(quotes).map(key =>
  '<button type="button" data-symbol="' + key + '">' + key + "</button>").join("");
byId("dates").innerHTML = sessions.map(date => "<span>" + date + "</span>").join("");
byId("roster").innerHTML = agents.map(([id, icon, name, status]) =>
  '<button type="button" class="agent" data-agent="' + id + '"><span class="icon" aria-hidden="true">' +
  icon + "</span><strong>" + name + "</strong><small>" + status + "</small></button>").join("");
document.querySelectorAll("[data-symbol]").forEach(button => button.onclick = () => {
  symbol = button.dataset.symbol;
  renderMarket();
});
document.querySelectorAll("[data-view]").forEach(button => button.onclick = () => {
  view = button.dataset.view;
  if (view === "replay") byId("widget").replaceChildren();
  renderMarket();
});
document.querySelectorAll("[data-agent]").forEach(button => button.onclick = () => inspectAgent(button.dataset.agent));
document.querySelectorAll("[data-book]").forEach(button => button.onclick = () => showBook(button.dataset.book));
document.querySelectorAll(".rail nav a").forEach(link => link.onclick = () => {
  document.querySelector(".rail nav .selected")?.classList.remove("selected");
  link.classList.add("selected");
});
const easternTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", timeZoneName: "short"
});
const updateClock = () => { byId("clock").textContent = easternTime.format(new Date()); };
updateClock();
setInterval(updateClock, 10000);
new ResizeObserver(drawChart).observe(byId("chart"));
renderMarket();
inspectAgent(selectedAgent);
showBook("A");
