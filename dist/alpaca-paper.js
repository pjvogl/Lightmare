"use strict";

const form = document.getElementById("paper-form");
const keyField = document.getElementById("key");
const secretField = document.getElementById("secret");
const symbolField = document.getElementById("symbol");
const status = document.getElementById("status");
const button = form.querySelector("button");

form.addEventListener("submit", async event => {
  event.preventDefault();
  const key = keyField.value.trim();
  const secret = secretField.value.trim();
  const symbol = symbolField.value.trim().toUpperCase();
  if (!key || !secret || !/^[A-Z][A-Z0-9.-]{0,9}$/.test(symbol)) {
    status.textContent = "Enter your paper key ID, paper secret, and a valid stock symbol.";
    return;
  }
  keyField.value = "";
  secretField.value = "";
  button.disabled = true;
  status.textContent = "Checking Alpaca Paper Trading…";

  const read = url => fetch(url, {
    method: "GET",
    headers: {"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret},
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(12000)
  });

  try {
    const response = await read("https://paper-api.alpaca.markets/v2/account");
    if (response.status === 401 || response.status === 403) {
      status.textContent = "Alpaca rejected the key ID or secret. Use a matching pair from the Paper Trading dashboard.";
      return;
    }
    if (!response.ok) {
      status.textContent = "Alpaca returned HTTP " + response.status + " while checking the paper account.";
      return;
    }
    const account = await response.json();
    if (typeof account.status !== "string" || !/^[A-Z_]{1,40}$/.test(account.status)) {
      status.textContent = "Alpaca returned an unexpected account response.";
      return;
    }
    status.textContent = "Paper credentials verified. Account status: " + account.status + ".";
    try {
      const quoteResponse = await read("https://data.alpaca.markets/v2/stocks/" + encodeURIComponent(symbol) + "/quotes/latest?feed=iex");
      if (!quoteResponse.ok) throw Error();
      const {quote} = await quoteResponse.json();
      if (!(Number.isFinite(quote?.bp) && quote.bp > 0 && Number.isFinite(quote.ap) &&
            quote.ap >= quote.bp && typeof quote.t === "string" && Number.isFinite(Date.parse(quote.t)))) throw Error();
      status.textContent += "\n" + symbol + " (IEX) · bid $" + quote.bp + " · ask $" + quote.ap +
        "\nQuote timestamp: " + new Date(quote.t).toISOString();
    } catch {
      status.textContent += "\n" + symbol + " quote unavailable. Verify your market-data access or try another symbol.";
    }
  } catch {
    status.textContent = "Your browser could not reach Alpaca’s paper account endpoint. Check your connection and try again.";
  } finally {
    button.disabled = false;
  }
});
button.disabled = false;
