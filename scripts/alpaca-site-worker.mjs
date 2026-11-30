const secureHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src https://paper-api.alpaca.markets https://data.alpaca.markets; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
};


export async function handle(request, assets, env = {}) {
  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/paper-ledger/") && url.pathname !== "/api/paper-ledger/status") {
    return paperLedgerApi(request,env,url.pathname.split("/").at(-1));
  }
  if (url.pathname === "/api/paper-ledger/status") {
    const headers = {"Cache-Control":"no-store"};
    if (request.method !== "GET") return new Response(null,{status:405,headers});
    if (!request.headers.get("oai-authenticated-user-id")) return new Response(null,{status:403,headers});
    if (!env.DB) return Response.json({status:"unavailable"},{status:503,headers});
    try {
      const row = await env.DB.prepare(
        "SELECT (SELECT count(*) FROM paper_sessions) AS sessions, " +
        "(SELECT count(*) FROM paper_intents) AS intents, (SELECT count(*) FROM paper_fills) AS fills"
      ).first();
      return Response.json({status:"ready",sessions:row.sessions,intents:row.intents,fills:row.fills},{headers});
    } catch {
      return Response.json({status:"unavailable"},{status:503,headers});
    }
  }
  const path = url.pathname === "/" ? "/index.html" : url.pathname;
  const asset = Object.hasOwn(assets, path) ? assets[path] : null;
  if (!asset) return new Response("Not found", {status:404});
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {status:405});
  }
  return new Response(request.method === "HEAD" ? null : asset.body, {
    headers: { ...(/^\/alpaca-paper(?:[.-])/.test(path) ? secureHeaders : {}), "Content-Type": asset.type }
  });
}
