-- «شات كيف»: the owner's sticker / emoji library, offered to everybody.
-- `name` was the Telegram short name and reached every phone: it is our own id
-- from now on, `source` / `title` (Telegram's) are for the owner only.
ALTER TABLE sticker_packs
  ADD COLUMN source TEXT,
  ADD COLUMN label TEXT NOT NULL DEFAULT '',
  ADD COLUMN emoji BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN published BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN pos INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN withdrawn_at TIMESTAMPTZ;
UPDATE sticker_packs SET source = name;
ALTER TABLE sticker_packs ALTER COLUMN source SET NOT NULL;

ALTER TABLE stickers DROP CONSTRAINT stickers_pack_fkey;
ALTER TABLE stickers ADD CONSTRAINT stickers_pack_fkey
  FOREIGN KEY (pack) REFERENCES sticker_packs(name) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE user_sticker_packs DROP CONSTRAINT user_sticker_packs_pack_fkey;
ALTER TABLE user_sticker_packs ADD CONSTRAINT user_sticker_packs_pack_fkey
  FOREIGN KEY (pack) REFERENCES sticker_packs(name) ON DELETE CASCADE ON UPDATE CASCADE;
UPDATE sticker_packs SET name = 'k' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20);
CREATE UNIQUE INDEX sticker_packs_source ON sticker_packs (lower(source)) WHERE withdrawn_at IS NULL;

-- A one-colour emoji that takes the colour of the words around it.
ALTER TABLE stickers ADD COLUMN tint BOOLEAN NOT NULL DEFAULT false;

-- «توثيق»: given by the owner only; the emoji he picked (none = the كيف mark).
ALTER TABLE users
  ADD COLUMN verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN badge_sticker UUID REFERENCES stickers(id) ON DELETE SET NULL;
