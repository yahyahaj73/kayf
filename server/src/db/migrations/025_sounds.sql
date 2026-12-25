-- «مكتبة الأصوات»: short clips the owner uploads; every member can use them.
CREATE TABLE sounds (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 60),
  mime        TEXT NOT NULL,
  duration    REAL NOT NULL,
  data        BYTEA NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
