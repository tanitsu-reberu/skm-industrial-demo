-- Dedicated Telegram-only SSH identity. No website/auth/lock changes.
ALTER TABLE telegram_config ADD COLUMN egress_mode TEXT NOT NULL DEFAULT 'direct'
 CHECK (egress_mode IN ('direct','ssh-nl'));
ALTER TABLE telegram_config ADD COLUMN egress_generation BIGINT NOT NULL DEFAULT 0 CHECK (egress_generation >= 0);
ALTER TABLE telegram_config ADD COLUMN egress_pending_generation BIGINT
 CHECK (egress_pending_generation > egress_generation);
ALTER TABLE telegram_config ADD COLUMN egress_ready BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE telegram_config ADD COLUMN egress_verified_at TIMESTAMPTZ;
CREATE UNIQUE INDEX telegram_config_installation_unique ON telegram_config(installation_id);
CREATE TABLE telegram_egress_identities (
 installation_id UUID NOT NULL REFERENCES telegram_config(installation_id),
 generation BIGINT NOT NULL CHECK (generation > 0),
 envelope JSONB NOT NULL CHECK (jsonb_typeof(envelope) = 'object' AND envelope->>'version' = '1'),
 public_key TEXT NOT NULL CHECK (public_key ~ '^ssh-ed25519 [A-Za-z0-9+/]+={0,2}$'),
 fingerprint TEXT NOT NULL CHECK (fingerprint ~ '^SHA256:[A-Za-z0-9+/]{43}$'),
 state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','active','retired')),
 verified_at TIMESTAMPTZ, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(installation_id,generation)
);
CREATE UNIQUE INDEX telegram_egress_one_active ON telegram_egress_identities(installation_id) WHERE state='active';
REVOKE ALL ON telegram_egress_identities FROM PUBLIC;
