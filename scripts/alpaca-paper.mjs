import { pathToFileURL } from "node:url";

const paper = "https://paper-api.alpaca.markets";
const data = "https://data.alpaca.markets";

export async function checkPaper({ key, secret, symbols, request = fetch, now = Date.now }) {
  if (!key || !secret) throw new Error("Set the Alpaca PAPER key and secret in your local environment.");
  if (!symbols.length || symbols.length > 25 || symbols.some(symbol => !/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol))) {
    throw new Error("Supply 1 to 25 valid U.S. stock symbols.");
  }
  const headers = { "APCA-API-KEY-ID": key, "APCA-API-SECRET-KEY": secret };
  async function read(origin, path) {
    let response;
    try {
      response = await request(origin + path, { method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(10000) });
    } catch {
      throw new Error("Could not reach " + origin + ". Check your network and try again.");
    }
    if (!response.ok) throw new Error(origin + " returned HTTP " + response.status + ". Check your paper credentials and data access.");
    return response.json();
  }
  const account = await read(paper, "/v2/account");
  if (typeof account.status !== "string") throw new Error("Alpaca returned an unexpected paper account response.");
  const [clock, latest, ...assets] = await Promise.all([
    read(paper, "/v2/clock"),
    read(data, "/v2/stocks/quotes/latest?feed=iex&symbols=" + encodeURIComponent(symbols.join(","))),
    ...symbols.map(symbol => read(paper, "/v2/assets/" + encodeURIComponent(symbol)))
  ]);
  const capturedAt = now();
  return {
    mode: "paper",
    accountStatus: account.status,
    tradingBlocked: typeof account.trading_blocked === "boolean" ? account.trading_blocked : null,
    marketOpen: typeof clock.is_open === "boolean" ? clock.is_open : null,
    feed: "IEX",
    capturedAt: new Date(capturedAt).toISOString(),
    quotes: symbols.map((symbol, index) => {
      const quote = latest.quotes?.[symbol];
      const age = quote ? capturedAt - Date.parse(quote.t) : NaN;
      const twoSided = Number.isFinite(quote?.bp) && quote.bp > 0 &&
        Number.isFinite(quote?.ap) && quote.ap >= quote.bp;
      const valid = twoSided && Number.isFinite(age) && age >= 0;
      const asset = assets[index];
      return {
        symbol,
        exchange: asset.exchange ?? null,
        tradable: typeof asset.tradable === "boolean" ? asset.tradable : null,
        fractionable: typeof asset.fractionable === "boolean" ? asset.fractionable : null,
        quoteAt: valid ? quote.t : null,
        bid: valid ? quote.bp : null,
        ask: valid ? quote.ap : null,
        ageSeconds: valid ? Math.round(age / 1000) : null,
        spreadBps: valid ? Number((20000 * (quote.ap - quote.bp) / (quote.ap + quote.bp)).toFixed(2)) : null,
        freshAtCapture: valid && age <= 300000
      };
    })
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await checkPaper({
      key: process.env.ALPACA_PAPER_KEY_ID,
      secret: process.env.ALPACA_PAPER_SECRET_KEY,
      symbols: [...new Set((process.argv.length > 2 ? process.argv.slice(2) : ["AAPL"]).map(symbol => symbol.trim().toUpperCase()))]
    });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
