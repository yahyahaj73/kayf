-- «تعطيل المشاركة»: only the side that turned it on can turn it off. One flag per
-- side; `no_share` stays for chats where it was on before (who did it was not
-- stored): either side may end it once.
ALTER TABLE chat_settings ADD COLUMN no_share_a BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE chat_settings ADD COLUMN no_share_b BOOLEAN NOT NULL DEFAULT false;
