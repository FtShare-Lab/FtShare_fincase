CREATE TABLE IF NOT EXISTS market_snapshot_publications (
  kind TEXT NOT NULL CHECK(kind IN ('vix','basis')),
  date TEXT NOT NULL,
  sha TEXT NOT NULL,
  pr INTEGER NOT NULL,
  body TEXT NOT NULL,
  published TEXT NOT NULL,
  PRIMARY KEY(kind,date),
  UNIQUE(kind,sha)
);
