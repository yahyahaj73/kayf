-- «مسح السجل» empties a chat but keeps it in the list (until it is deleted).
ALTER TABLE chat_state ADD COLUMN kept BOOLEAN NOT NULL DEFAULT false;
