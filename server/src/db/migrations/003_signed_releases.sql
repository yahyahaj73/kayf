-- Ed25519-signed releases, owner-only test channel, owner install confirmation.

-- 'testing' = published to the owner's phone only.
ALTER TYPE release_status ADD VALUE IF NOT EXISTS 'testing';

-- Base64 Ed25519 signature (made in CI with a key that lives only in GitHub
-- Secrets) over: "kayf-update-v1\n<package>\n<versionCode>\n<size>\n<sha256>".
ALTER TABLE app_releases ADD COLUMN update_signature TEXT;

-- Set when the owner's phone reports it is running this exact version.
-- A release can only be made forced after that.
ALTER TABLE app_releases ADD COLUMN owner_verified_at TIMESTAMPTZ;

-- Releases from before signing can never be offered again.
UPDATE app_releases SET status = 'withdrawn', mandatory = FALSE, was_mandatory = FALSE
 WHERE update_signature IS NULL AND status = 'published';
UPDATE app_releases SET was_mandatory = FALSE WHERE update_signature IS NULL;
