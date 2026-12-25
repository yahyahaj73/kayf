-- Drafts uploaded before update signing existed can never be published: archive them.
UPDATE app_releases SET status = 'archived' WHERE status = 'draft' AND update_signature IS NULL;
