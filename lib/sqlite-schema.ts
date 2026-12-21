export const sqliteSchema = `
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, phase TEXT NOT NULL DEFAULT 'SETUP', budget INTEGER NOT NULL CHECK(budget>0),
      lot_id TEXT REFERENCES lots(id), mode TEXT NOT NULL DEFAULT 'LIVE', page INTEGER NOT NULL DEFAULT 0,
      event_id TEXT REFERENCES events(id), created_at TEXT NOT NULL, finished_at TEXT, archived_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_session ON sessions((1)) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), position INTEGER NOT NULL,
      name TEXT NOT NULL, initial INTEGER NOT NULL CHECK(initial>0), balance INTEGER NOT NULL CHECK(balance>=0),
      bid INTEGER NOT NULL DEFAULT 0 CHECK(bid>=0), UNIQUE(session_id,position)
    );
    CREATE TABLE IF NOT EXISTS lots (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), number INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, started_at TEXT, discarded_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS lot_number ON lots(session_id,number) WHERE discarded_at IS NULL;
    CREATE TABLE IF NOT EXISTS lot_products (
      lot_id TEXT PRIMARY KEY REFERENCES lots(id),
      opening_bid INTEGER CHECK(opening_bid>0),
      market_value INTEGER NOT NULL CHECK(market_value>0)
    );
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), lot_id TEXT NOT NULL REFERENCES lots(id),
      group_id TEXT NOT NULL REFERENCES groups(id), price INTEGER NOT NULL CHECK(price>0),
      balance_before INTEGER NOT NULL CHECK(balance_before>=0), balance_after INTEGER NOT NULL CHECK(balance_after>=0),
      bids TEXT NOT NULL, completed_at TEXT NOT NULL, reversed_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_sale ON sales(lot_id) WHERE reversed_at IS NULL;
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), type TEXT NOT NULL,
      payload TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts (
      session_id TEXT NOT NULL REFERENCES sessions(id), key TEXT NOT NULL, fingerprint TEXT NOT NULL,
      version INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(session_id,key)
    );
    CREATE TABLE IF NOT EXISTS revision (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
    INSERT OR IGNORE INTO revision VALUES(1,0);
    CREATE TABLE IF NOT EXISTS auth_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS login_attempts (id INTEGER PRIMARY KEY, at INTEGER NOT NULL);

`;
