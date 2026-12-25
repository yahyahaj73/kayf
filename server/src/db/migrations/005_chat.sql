-- End-to-end encrypted chat. The server only stores public keys and opaque
-- ciphertext; it can never read a message.

-- One device per account (for now). A new identity key = a new device id,
-- so friends notice ("safety code changed") and old ciphertext is dropped.
CREATE TABLE chat_devices (
  user_id             UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  device_id           UUID NOT NULL DEFAULT gen_random_uuid(),
  identity_key        TEXT NOT NULL,          -- Curve25519, base64
  signing_key         TEXT NOT NULL,          -- Ed25519, base64
  fallback_key_id     TEXT,
  fallback_key        TEXT,
  fallback_signature  TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Single-use keys handed out to start a new session. Signed by the device.
CREATE TABLE chat_one_time_keys (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_id   UUID NOT NULL,
  key_id      TEXT NOT NULL,
  public_key  TEXT NOT NULL,
  signature   TEXT NOT NULL,
  UNIQUE (user_id, device_id, key_id)
);

-- The mailbox: ciphertext waiting for its recipient's device. Deleted as soon
-- as the device confirms it, or after 30 days.
CREATE TABLE chat_messages (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_device    UUID NOT NULL,
  sender_device       UUID NOT NULL,
  sender_identity_key TEXT NOT NULL,
  client_id           TEXT NOT NULL,          -- sender's id: retries don't duplicate
  kind                SMALLINT NOT NULL,      -- 0 = pre-key message, 1 = normal
  body                TEXT NOT NULL,          -- base64 ciphertext
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (sender_id, client_id)
);
CREATE INDEX chat_messages_inbox_idx ON chat_messages (recipient_id, recipient_device, created_at);
CREATE INDEX chat_messages_age_idx ON chat_messages (created_at);

-- "Delivered" notices for senders (✓✓). Read receipts travel encrypted.
CREATE TABLE chat_receipts (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- the sender
  peer_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,  -- who received it
  client_id   TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chat_receipts_user_idx ON chat_receipts (user_id, id);
