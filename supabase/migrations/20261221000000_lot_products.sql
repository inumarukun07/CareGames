CREATE TABLE IF NOT EXISTS care_auction.lot_products (
  lot_id TEXT PRIMARY KEY REFERENCES care_auction.lots(id),
  opening_bid BIGINT CHECK (opening_bid > 0),
  market_value BIGINT NOT NULL CHECK (market_value > 0)
);

ALTER TABLE care_auction.lot_products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON care_auction.lot_products FROM PUBLIC, anon, authenticated;
