# Book C paper portfolio

This module makes paper order and reconciliation decisions. It is not registered as a job and receives no credentials.

The durable ledger must use atomic insert-on-conflict semantics when claiming an intent and compare an existing intent with the requested body. An acknowledged broker ID is immutable. The session record is write-once and needs a trusted research publisher. That publisher must derive researchApproved from verified evidence, liquidity, and a validated return after costs. A chat transcript is not an order input.

A broker adapter must paginate account activities, positions, and orders as applicable, return the confirmed order for a client ID, and map a confirmed not-found result to null. A timeout is not a not-found result. Fill upserts must reject conflicting values for an existing activity ID. Process one session at a time. Before permitting an entry, verify the managed account has no conflicting open order or existing position. Use the exchange calendar for session times. Resume uncertain submissions by querying Alpaca, and pause if a terminal exit leaves a position or any order or fill is unmatched. Configure alerting before enabling the runner.

Run the tests with Node 20+:
```
node --test scripts/paper-portfolio.test.mjs
```
