CREATE TABLE accounts (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  email_key text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  verified_at timestamptz
);

CREATE TABLE email_confirmations (
  token_hash bytea PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  expires_at timestamptz NOT NULL,
  used_at timestamptz
);

CREATE TABLE email_outbox (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id),
  ciphertext bytea,
  status text NOT NULL CHECK (status IN ('pending', 'sent')),
  next_attempt_at timestamptz NOT NULL,
  CHECK ((status = 'pending') = (ciphertext IS NOT NULL))
);

CREATE INDEX email_outbox_pending_idx ON email_outbox (next_attempt_at, id) WHERE status = 'pending';
