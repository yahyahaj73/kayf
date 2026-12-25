-- Encrypted attachments (photos, videos, files, voice and video messages).
-- The bytes are encrypted on the sender's phone with a one-off key that only
-- travels inside the end-to-end encrypted message; the server can't open them.
-- Deleted once the recipient has saved it, or after 30 days.
CREATE TABLE chat_files (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id   UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  size_bytes    INTEGER NOT NULL,
  data          BYTEA NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX chat_files_age_idx ON chat_files (created_at);
