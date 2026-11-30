const secureHeaders = {
  "Cache-Control": "no-store",
  "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src https://paper-api.alpaca.markets https://data.alpaca.markets; form-action 'none'; frame-ancestors 'none'; base-uri 'none'",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff"
};


export function handle(request, assets) {
  const url = new URL(request.url);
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
