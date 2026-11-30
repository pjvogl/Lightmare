# Lightmare

Lightmare is a paper-trading research dashboard with an agent roster, historical trade journal, TradingView market panel, and cross-sector research snapshot screening.

To preview the dashboard locally, run `python3 -m http.server 8000 --directory dist` in this repository and open `http://localhost:8000`.

The dashboard uses simulated trades and has no brokerage connection. The market widget needs an internet connection. The research screen evaluates imported JSON snapshots.
