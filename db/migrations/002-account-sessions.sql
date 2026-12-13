CREATE TABLE sessions (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);

CREATE TABLE login_attempts (
  email_key text PRIMARY KEY,
  failures timestamptz[] NOT NULL DEFAULT '{}',
  blocked_until timestamptz
);
