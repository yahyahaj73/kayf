-- «النسخ الاحتياطي»: one encrypted copy per user (the key comes from the user's
-- backup password on the phone; the server cannot read it). Replaced each time.
CREATE TABLE backups (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  size_bytes  INT NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE backup_chunks (
  user_id  UUID NOT NULL REFERENCES backups(user_id) ON DELETE CASCADE,
  idx      INT NOT NULL,
  data     BYTEA NOT NULL,
  PRIMARY KEY (user_id, idx)
);
