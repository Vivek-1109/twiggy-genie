CREATE TABLE IF NOT EXISTS app_user (
  id text PRIMARY KEY, name text NOT NULL, email text NOT NULL UNIQUE, email_verified boolean NOT NULL,
  image text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_session (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES app_user(id) ON DELETE CASCADE, token text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL, ip_address text, user_agent text, created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_account (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
  account_id text NOT NULL, provider_id text NOT NULL, access_token text, refresh_token text, id_token text,
  access_token_expires_at timestamptz, refresh_token_expires_at timestamptz, scope text, password text,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_verification (
  id text PRIMARY KEY, identifier text NOT NULL, value text NOT NULL, expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL, updated_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS profiles (
  user_id text PRIMARY KEY REFERENCES app_user(id) ON DELETE CASCADE, data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS mcp_tokens (
  digest text PRIMARY KEY, user_id text NOT NULL REFERENCES app_user(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS restaurants (
  id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL, description text NOT NULL,
  lat real NOT NULL, lng real NOT NULL, rating real NOT NULL, open_hours text NOT NULL, is_open boolean NOT NULL, price_band integer NOT NULL
);
CREATE TABLE IF NOT EXISTS dishes (
  id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants(id), name text NOT NULL,
  veg_type text NOT NULL, jain_friendly boolean NOT NULL, spice_level integer NOT NULL, allergens jsonb NOT NULL,
  price integer NOT NULL, prep_minutes integer NOT NULL, rating real NOT NULL
);
CREATE TABLE IF NOT EXISTS carts (
  user_id text PRIMARY KEY REFERENCES profiles(user_id) ON DELETE CASCADE, data jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS previews (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL, data jsonb NOT NULL, high_value_requested boolean NOT NULL DEFAULT false, order_id text
);
CREATE TABLE IF NOT EXISTS orders (
  id text PRIMARY KEY, user_id text NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
  placed_at timestamptz NOT NULL, cancelled_at timestamptz, data jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS restaurants_city_idx ON restaurants(city);
CREATE INDEX IF NOT EXISTS dishes_restaurant_idx ON dishes(restaurant_id);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id);
ALTER TABLE app_user ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_account ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_verification ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE mcp_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE dishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE carts ENABLE ROW LEVEL SECURITY;
ALTER TABLE previews ENABLE ROW LEVEL SECURITY;
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
