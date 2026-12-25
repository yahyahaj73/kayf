-- Which file a message carries (the body is sealed, so it can't be searched).
-- Forwarded copies share one file: it is deleted with the last message, story
-- or memory that uses it. Older rows are filled in by the server (file-refs.ts).
ALTER TABLE messages ADD COLUMN file_id UUID;
CREATE INDEX messages_file_idx ON messages (file_id) WHERE file_id IS NOT NULL;
