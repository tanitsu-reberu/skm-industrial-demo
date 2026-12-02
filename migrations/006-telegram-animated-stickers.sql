-- Public artwork delivery has its own queue: failure never replays text/mail.
CREATE TABLE telegram_sticker_sets (
 bot_id BIGINT PRIMARY KEY, name TEXT NOT NULL, assets JSONB NOT NULL,
 verified_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE telegram_sticker_deliveries (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), bot_id BIGINT NOT NULL, chat_id BIGINT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN('new','read','answered')),
 dedupe_key TEXT NOT NULL UNIQUE, reply_to_message_id BIGINT,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN('pending','claimed','retry_wait','sent','dead')),
 attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 claim_id UUID, fence BIGINT, lease_until TIMESTAMPTZ, message_id BIGINT,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 expires_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()+interval '24 hours'
);
CREATE INDEX telegram_stickers_due ON telegram_sticker_deliveries(state,next_attempt_at);
REVOKE ALL ON telegram_sticker_sets,telegram_sticker_deliveries FROM PUBLIC;
