"use strict";

const form = document.getElementById("paper-form");
const keyField = document.getElementById("key");
const secretField = document.getElementById("secret");
const symbolField = document.getElementById("symbol");
const status = document.getElementById("status");
const button = form.querySelector("button");

form.addEventListener("submit", async event => {
  event.preventDefault();
  button.disabled = true;
  status.textContent = "Checking Alpaca Paper Trading…";
  const body = JSON.stringify({
    key: keyField.value.trim(), secret: secretField.value.trim(), symbol: symbolField.value.trim().toUpperCase()
  });
  keyField.value = "";
  secretField.value = "";
  try {
    const response = await fetch("/api/alpaca-paper", {
      method: "POST", headers: {"Content-Type":"application/json"}, body, cache:"no-store", redirect:"error"
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Alpaca connection check failed.");
    const quote = result.quote
      ? result.symbol + " (IEX) · bid $" + result.quote.bid + " · ask $" + result.quote.ask +
        "\nQuote timestamp: " + result.quote.time
      : result.symbol + " quote unavailable. " + result.quoteMessage;
    status.textContent = "Paper credentials verified. Account status: " + result.status + ".\n" + quote;
  } catch (error) {
    status.textContent = error instanceof SyntaxError
      ? "The connection service is unavailable. Reload this page and try again."
      : error.message;
  } finally {
    button.disabled = false;
  }
});
button.disabled = false;
