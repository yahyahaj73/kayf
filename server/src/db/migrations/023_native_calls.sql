-- Android builds that draw the incoming call themselves (full screen, also on
-- the lock screen) get a data push instead of a ready-made notification.
ALTER TABLE push_subscriptions ADD COLUMN native_calls BOOLEAN NOT NULL DEFAULT false;
