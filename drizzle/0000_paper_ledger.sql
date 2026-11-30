CREATE TABLE paper_sessions (
  session_date TEXT PRIMARY KEY,
  book TEXT NOT NULL CHECK (book = 'C'),
  side TEXT NOT NULL CHECK (side IN ('buy', 'cash')),
  symbol TEXT,
  recorded_at TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  CHECK ((side = 'buy' AND symbol IS NOT NULL) OR (side = 'cash' AND symbol IS NULL))
);
--> statement-breakpoint
CREATE TABLE paper_intents (
  client_order_id TEXT PRIMARY KEY,
  session_date TEXT NOT NULL REFERENCES paper_sessions(session_date),
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  body_json TEXT NOT NULL,
  broker_order_id TEXT UNIQUE,
  created_at TEXT NOT NULL,
  UNIQUE (session_date, side)
);
--> statement-breakpoint
CREATE TABLE paper_fills (
  broker_activity_id TEXT PRIMARY KEY,
  broker_order_id TEXT NOT NULL REFERENCES paper_intents(broker_order_id),
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  quantity TEXT NOT NULL,
  price TEXT NOT NULL,
  executed_at TEXT NOT NULL
);
