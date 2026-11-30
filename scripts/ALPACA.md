# Alpaca paper connection

1. Sign into the [Alpaca dashboard](https://app.alpaca.markets/) and select Paper Trading.
2. Generate paper API credentials in the paper dashboard. Keep them local and out of chat, GitHub, and browser source.
3. With Node.js 20 or later, open Bash in this checkout. Enter the credentials at the hidden prompts:

   ```bash
   read -rsp 'Paper key ID: ' ALPACA_PAPER_KEY_ID; echo
   read -rsp 'Paper secret: ' ALPACA_PAPER_SECRET_KEY; echo
   export ALPACA_PAPER_KEY_ID ALPACA_PAPER_SECRET_KEY
   node scripts/alpaca-paper.mjs AAPL
   unset ALPACA_PAPER_KEY_ID ALPACA_PAPER_SECRET_KEY
   ```

   Pass additional tickers to check multiple symbols. The output shows account status, timestamped IEX bid and ask, and each symbol's fractional eligibility. It does not contain keys or account IDs. IEX quotes are from one exchange. Check the timestamp before using a quote in a cutoff-based scan. Save the output only if you need it as a local evidence record.

This verification uses GET requests to Alpaca paper and market-data endpoints. It cannot place orders, connect to a live trading account, or load a quote into the Lightmare dashboard automatically.
