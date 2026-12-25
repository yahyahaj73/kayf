-- Two accounts on one phone: the same push address may belong to both.
ALTER TABLE push_subscriptions DROP CONSTRAINT push_subscriptions_token_key;
ALTER TABLE push_subscriptions ADD CONSTRAINT push_subscriptions_token_user_key UNIQUE (token, user_id);
