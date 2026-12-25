-- Sign in with the username + password only (like normal
-- apps). The separate private login name is gone, with the data it held.
ALTER TABLE users DROP COLUMN login_name;
ALTER TABLE users DROP COLUMN login_name_chosen;
