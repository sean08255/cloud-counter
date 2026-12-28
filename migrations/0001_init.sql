-- Money is stored in centavos. Times are UTC milliseconds; "day" is the shop's own calendar day.
-- One install is one shop, so there is a single row here.
CREATE TABLE shop (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT ''
);
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('owner', 'cashier')),
  salt TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE TABLE login_tries (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  count INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  brand TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL CHECK (category IN ('disposable', 'pod', 'juice', 'device', 'parts', 'other')),
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE variants (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  flavor TEXT NOT NULL DEFAULT '',
  nicotine_mg REAL CHECK (nicotine_mg IS NULL OR nicotine_mg >= 0),
  price INTEGER NOT NULL CHECK (price >= 0),
  cost INTEGER NOT NULL CHECK (cost >= 0),
  -- The database itself refuses to sell stock that is not there.
  stock INTEGER NOT NULL DEFAULT 0 CONSTRAINT enough_stock CHECK (stock >= 0),
  low_at INTEGER NOT NULL DEFAULT 5 CHECK (low_at >= 0),
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE sales (
  id TEXT PRIMARY KEY,
  number INTEGER NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id),
  subtotal INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= subtotal),
  total INTEGER NOT NULL CHECK (total = subtotal - discount),
  method TEXT NOT NULL CHECK (method IN ('cash', 'gcash', 'maya')),
  tendered INTEGER NOT NULL CHECK (tendered >= total),
  reference TEXT NOT NULL DEFAULT '',
  age_checked INTEGER NOT NULL CONSTRAINT age_check CHECK (age_checked = 1),
  voided_at INTEGER,
  voided_by TEXT REFERENCES users(id),
  day TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  -- One key per checkout, so a double tap or a retry never sells twice.
  checkout_key TEXT NOT NULL UNIQUE
);
CREATE INDEX sales_day ON sales(day);
CREATE TABLE sale_items (
  sale_id TEXT NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL REFERENCES variants(id),
  label TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  price INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  PRIMARY KEY (sale_id, variant_id)
) WITHOUT ROWID;
CREATE TABLE stock_moves (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL REFERENCES variants(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'delivery', 'sale', 'void', 'count', 'damaged')),
  qty INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX moves_time ON stock_moves(created_at);
