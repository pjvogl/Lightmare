const origin = "https://lightmare.pjvogl3.chatgpt.site";
const paper = "https://paper-api.alpaca.markets";
const data = "https://data.alpaca.markets";
const secureHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
};

const json = (body, status = 200) => Response.json(body, { status, headers: secureHeaders });

export async function handle(request, assets, upstream = (url, options) => fetch(url, options)) {
  const url = new URL(request.url);
  if (url.pathname !== "/api/alpaca-paper") {
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const asset = Object.hasOwn(assets,path) ? assets[path] : null;
    if (!asset) return new Response("Not found", {status:404});
    if (request.method !== "GET" && request.method !== "HEAD") return new Response("Method not allowed", {status:405});
    return new Response(request.method === "HEAD" ? null : asset.body, {
      headers: { ...(path.startsWith("/alpaca-paper.") ? secureHeaders : {}), "Content-Type": asset.type }
    });
  }
  if (request.method !== "POST") return json({error:"Use the connection form."},405);
  if (request.headers.get("Origin") !== origin || request.headers.get("Sec-Fetch-Site") !== "same-origin") {
    return json({error:"Open the connection form directly on Lightmare."},403);
  }
  const length = Number(request.headers.get("Content-Length"));
  if (!request.headers.get("Content-Type")?.startsWith("application/json") || length < 1 || length > 2048) {
    return json({error:"Invalid connection request."},400);
  }
  let input;
  try { input = await request.json(); }
  catch { return json({error:"Invalid request."},400); }
  const { key, secret, symbol } = input ?? {};
  const credential = value => typeof value === "string" && /^[A-Za-z0-9_-]{1,256}$/.test(value);
  if (!credential(key) || !credential(secret) || typeof symbol !== "string" || !/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) {
    return json({error:"Enter your Alpaca paper key ID, secret, and a valid stock symbol."},400);
  }
  const headers = {
    "APCA-API-KEY-ID": key,
    "APCA-API-SECRET-KEY": secret,
    "Cache-Control": "no-store"
  };
  const read = endpoint => upstream(endpoint,{
    method:"GET", headers, redirect:"error", signal:AbortSignal.timeout(8000)
  });
  let account;
  try {
    const response = await read(paper + "/v2/account");
    if (response.status === 401 || response.status === 403) {
      return json({error:"Alpaca rejected these credentials. Use keys from its Paper Trading dashboard."},401);
    }
    if (!response.ok) {
      return json({error:"Alpaca returned HTTP " + response.status + " while checking the paper account."},502);
    }
    account = await response.json();
    if (typeof account.status !== "string" || !/^[A-Z_]{1,40}$/.test(account.status)) throw new Error();
  } catch {
    return json({error:"Lightmare could not complete the request to Alpaca. This error does not indicate that your paper keys are invalid."},502);
  }
  const result = {status:account.status,symbol,quote:null,quoteMessage:"Alpaca did not return a valid two-sided IEX quote."};
  try {
    const response = await read(data + "/v2/stocks/" + encodeURIComponent(symbol) + "/quotes/latest?feed=iex");
    if (!response.ok) throw new Error();
    const { quote } = await response.json();
    if (Number.isFinite(quote?.bp) && quote.bp > 0 && Number.isFinite(quote.ap) && quote.ap >= quote.bp &&
        typeof quote.t === "string" && Number.isFinite(Date.parse(quote.t))) {
      result.quote = {bid:quote.bp,ask:quote.ap,time:new Date(quote.t).toISOString()};
    }
  } catch {
    result.quoteMessage = "Check market-data access or try another symbol.";
  }
  return json(result);
}
