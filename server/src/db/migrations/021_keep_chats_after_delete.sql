-- «حذف حسابي»: the friends keep the old chat. Cloud messages and
-- the files in them must therefore outlive the account row; the service deletes
-- what nobody should keep (account.service.ts / admin.service.ts).
ALTER TABLE messages DROP CONSTRAINT messages_user_a_fkey;
ALTER TABLE messages DROP CONSTRAINT messages_user_b_fkey;
ALTER TABLE messages DROP CONSTRAINT messages_sender_id_fkey;
ALTER TABLE chat_state DROP CONSTRAINT chat_state_peer_id_fkey;
ALTER TABLE cloud_files DROP CONSTRAINT cloud_files_owner_id_fkey;
CREATE INDEX IF NOT EXISTS cloud_files_owner_idx ON cloud_files (owner_id);
