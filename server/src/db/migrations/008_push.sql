-- Where to send "new message from X" notifications. One row per signed-in
-- device (session). Android uses Firebase (FCM), the iPhone/web app uses Web
-- Push. The notification never contains message content.
CREATE TABLE push_subscriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES sessions(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('fcm', 'webpush')),
  -- FCM: the registration token. Web Push: the endpoint URL.
  token       text NOT NULL UNIQUE,
  p256dh      text,
  auth        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  last_ok_at  timestamptz
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);
