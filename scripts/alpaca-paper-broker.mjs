const endpoint = "https://paper-api.alpaca.markets";
const marketData = "https://data.alpaca.markets";
const pageSize = 100;

export function makePaperBroker({ key, secret, request = fetch }) {
  if (!key || !secret) throw Error("Alpaca paper credentials are required.");
  async function read(origin, path, { body, missing, method = body ? "POST" : "GET" } = {}) {
    const headers = {"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret};
    if (body) headers["Content-Type"] = "application/json";
    const response = await request(origin + path,{
      method,
      headers,body:body ? JSON.stringify(body) : undefined,
      redirect:"error",signal:AbortSignal.timeout(8000)
    });
    if (missing && response.status === 404) return null;
    if (!response.ok) throw Error("Alpaca paper request failed with HTTP " + response.status + ".");
    return response.status === 204 ? null : response.json();
  }

  async function fillsForOrder(orderId) {
    const results = [];
    const seen = new Set();
    const params = new URLSearchParams({order_id:orderId,direction:"asc",page_size:String(pageSize)});
    for (let page = 0; page < 100; page++) {
      const fills = await read(endpoint,"/v2/account/activities/FILL?" + params);
      if (!Array.isArray(fills) || fills.some(fill=>fill?.order_id !== orderId)) {
        throw Error("Unexpected fill history for broker order.");
      }
      results.push(...fills);
      if (fills.length < pageSize) return results;
      const marker = fills.at(-1)?.id;
      if (typeof marker !== "string" || !marker || seen.has(marker)) throw Error("Fill pagination did not advance.");
      seen.add(marker);
      params.set("page_token",marker);
    }
    throw Error("Fill pagination limit reached. Reconciliation is incomplete.");
  }

  return {
    account:()=>read(endpoint,"/v2/account"),
    clock:()=>read(endpoint,"/v2/clock"),
    asset:symbol=>read(endpoint,"/v2/assets/"+encodeURIComponent(symbol)),
    position:symbol=>read(endpoint,"/v2/positions/"+encodeURIComponent(symbol),{missing:true}),
    openOrders:()=>read(endpoint,"/v2/orders?status=open&limit=1"),
    quote:async symbol=>{
      const {quote} = await read(marketData,"/v2/stocks/"+encodeURIComponent(symbol)+"/quotes/latest?feed=iex");
      return {symbol,bid:quote?.bp,ask:quote?.ap,quotedAt:quote?.t};
    },
    findByClientId:id=>read(endpoint,"/v2/orders:by_client_order_id?"+new URLSearchParams({client_order_id:id}),{missing:true}),
    submit:order=>read(endpoint,"/v2/orders",{body:order}),
    cancel:id=>read(endpoint,"/v2/orders/"+encodeURIComponent(id),{method:"DELETE"}),
    fillsForOrder
  };
}
