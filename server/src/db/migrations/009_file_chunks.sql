-- Big files (APKs ~20 MB, chat attachments up to 25 MB) are stored in 512 KB
-- pieces. Writing one 20 MB value made the free Postgres (256 MB RAM) crash.
CREATE TABLE app_release_chunks (
  release_id  UUID NOT NULL REFERENCES app_release_files(release_id) ON DELETE CASCADE,
  idx         INTEGER NOT NULL,
  data        BYTEA NOT NULL,
  PRIMARY KEY (release_id, idx)
);

CREATE TABLE chat_file_chunks (
  file_id  UUID NOT NULL REFERENCES chat_files(id) ON DELETE CASCADE,
  idx      INTEGER NOT NULL,
  data     BYTEA NOT NULL,
  PRIMARY KEY (file_id, idx)
);

-- Move what is already stored into pieces (APKs are already compressed, so
-- Postgres keeps them uncompressed and can slice them without loading all).
ALTER TABLE app_release_chunks ALTER COLUMN data SET STORAGE EXTERNAL;
ALTER TABLE chat_file_chunks ALTER COLUMN data SET STORAGE EXTERNAL;

INSERT INTO app_release_chunks (release_id, idx, data)
SELECT f.release_id, g, substring(f.data FROM g * 524288 + 1 FOR 524288)
  FROM app_release_files f,
       generate_series(0, (length(f.data) - 1) / 524288) AS g
 WHERE f.data IS NOT NULL;
ALTER TABLE app_release_files ALTER COLUMN data DROP NOT NULL;
UPDATE app_release_files SET data = NULL;

INSERT INTO chat_file_chunks (file_id, idx, data)
SELECT f.id, g, substring(f.data FROM g * 524288 + 1 FOR 524288)
  FROM chat_files f,
       generate_series(0, (length(f.data) - 1) / 524288) AS g
 WHERE f.data IS NOT NULL;
ALTER TABLE chat_files ALTER COLUMN data DROP NOT NULL;
UPDATE chat_files SET data = NULL;
