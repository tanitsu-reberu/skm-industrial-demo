-- Additive Telegram console. No network work or plaintext credentials in SQL.
CREATE TABLE telegram_config (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton), installation_id UUID NOT NULL DEFAULT gen_random_uuid(),
 config_generation BIGINT NOT NULL DEFAULT 0, token_generation BIGINT NOT NULL DEFAULT 0,
 envelope JSONB, verified BOOLEAN NOT NULL DEFAULT false, enabled BOOLEAN NOT NULL DEFAULT false,
 bot_id BIGINT, bot_username TEXT, setup_until TIMESTAMPTZ, updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO telegram_config(singleton) VALUES(true);
CREATE TABLE telegram_owner (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton), admin_id BIGINT NOT NULL REFERENCES users(id),
 email TEXT NOT NULL, user_id BIGINT NOT NULL, chat_id BIGINT NOT NULL, binding_generation BIGINT NOT NULL DEFAULT 1
);
CREATE TABLE telegram_auth_state (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton), session_id UUID,
 authorized_at TIMESTAMPTZ, expires_at TIMESTAMPTZ, auth_generation BIGINT NOT NULL DEFAULT 0,
 locked_at TIMESTAMPTZ, locked_until TIMESTAMPTZ, last_effective_now TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 time_frozen BOOLEAN NOT NULL DEFAULT false
);
INSERT INTO telegram_auth_state(singleton) VALUES(true);
CREATE TABLE telegram_bootstrap (
 id UUID PRIMARY KEY, nonce_hash TEXT UNIQUE NOT NULL, token_generation BIGINT NOT NULL,
 admin_id BIGINT NOT NULL, primary_hash TEXT NOT NULL, panel_hash TEXT NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL, candidate_user_id BIGINT, candidate_chat_id BIGINT,
 candidate_name TEXT, candidate_username TEXT, bot_confirmed BOOLEAN NOT NULL DEFAULT false,
 used_at TIMESTAMPTZ, revoked_at TIMESTAMPTZ
);
CREATE TABLE telegram_provision_grants (
 grant_hash TEXT PRIMARY KEY, admin_id BIGINT NOT NULL, primary_hash TEXT NOT NULL, panel_hash TEXT NOT NULL,
 purpose TEXT NOT NULL CHECK(purpose='provision_bot_token'), token_generation BIGINT NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL, used_at TIMESTAMPTZ, request_id UUID, revoked_at TIMESTAMPTZ
);
CREATE TABLE telegram_auth_challenges (
 id UUID PRIMARY KEY, owner_id BIGINT NOT NULL, chat_id BIGINT NOT NULL, prompt_id BIGINT,
 auth_generation BIGINT NOT NULL, token_generation BIGINT NOT NULL, expires_at TIMESTAMPTZ NOT NULL,
 consumed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX telegram_one_challenge ON telegram_auth_challenges(owner_id) WHERE consumed_at IS NULL;
CREATE TABLE totp_consumptions (
 subject TEXT NOT NULL, key_generation TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('web','telegram')),
 step BIGINT NOT NULL, fingerprint TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(subject,key_generation,purpose,step)
);
CREATE TABLE telegram_mini_sessions (
 bearer_hash TEXT PRIMARY KEY, owner_id BIGINT NOT NULL, session_id UUID NOT NULL, auth_generation BIGINT NOT NULL,
 token_generation BIGINT NOT NULL, binding_generation BIGINT NOT NULL, expires_at TIMESTAMPTZ NOT NULL, revoked_at TIMESTAMPTZ
);
CREATE TABLE telegram_launches (
 id UUID PRIMARY KEY, fingerprint TEXT UNIQUE NOT NULL, nonce_hash TEXT NOT NULL, client_nonce_hash TEXT NOT NULL,
 owner_id BIGINT NOT NULL, session_id UUID NOT NULL, auth_generation BIGINT NOT NULL,
 token_generation BIGINT NOT NULL, binding_generation BIGINT NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL, proof_expires_at TIMESTAMPTZ NOT NULL, consumed_at TIMESTAMPTZ
);
CREATE TABLE telegram_capabilities (
 token_hash TEXT PRIMARY KEY, purpose TEXT NOT NULL, context JSONB NOT NULL,
 expires_at TIMESTAMPTZ NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), used_at TIMESTAMPTZ
);
CREATE TABLE telegram_updates (
 token_generation BIGINT NOT NULL, update_id BIGINT NOT NULL, state TEXT NOT NULL DEFAULT 'claimed',
 outcome TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(token_generation,update_id)
);
CREATE TABLE telegram_worker_state (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK(singleton), fence BIGINT NOT NULL DEFAULT 0,
 lease_until TIMESTAMPTZ, last_update_id BIGINT, degraded_code TEXT
);
INSERT INTO telegram_worker_state(singleton) VALUES(true);
CREATE TABLE telegram_remote_messages (
 bot_id BIGINT NOT NULL, chat_id BIGINT NOT NULL, message_id BIGINT NOT NULL, session_id UUID, auth_generation BIGINT,
 personal BOOLEAN NOT NULL, cleanup_pending BOOLEAN NOT NULL DEFAULT false,
 cleanup_attempts INTEGER NOT NULL DEFAULT 0,cleanup_next_at TIMESTAMPTZ,cleanup_first_at TIMESTAMPTZ,cleanup_error TEXT,cleanup_terminal BOOLEAN NOT NULL DEFAULT false,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(bot_id,chat_id,message_id)
);
CREATE TABLE telegram_rate_limits (
 subject TEXT NOT NULL, purpose TEXT NOT NULL, window_at TIMESTAMPTZ NOT NULL,
 attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(subject,purpose)
);
CREATE TABLE contact_conversations (
 contact_id BIGINT PRIMARY KEY REFERENCES contact_requests(id) ON DELETE CASCADE,
 activity_seq BIGINT NOT NULL DEFAULT 1, read_through_seq BIGINT NOT NULL DEFAULT 0,
 answered_through_seq BIGINT NOT NULL DEFAULT 0, content_version BIGINT NOT NULL DEFAULT 1,
 last_activity_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE contact_messages (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), contact_id BIGINT NOT NULL REFERENCES contact_requests(id) ON DELETE CASCADE,
 direction TEXT NOT NULL CHECK(direction IN ('inbound','outbound','system')), source TEXT NOT NULL,
 message_id TEXT UNIQUE, parent_id TEXT, sender TEXT, recipient TEXT, body TEXT NOT NULL,
 body_hash TEXT NOT NULL, state TEXT NOT NULL, provenance TEXT NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX contact_messages_history ON contact_messages(contact_id,created_at,id);
CREATE TABLE contact_reply_jobs (
 id UUID PRIMARY KEY, contact_id BIGINT REFERENCES contact_requests(id) ON DELETE SET NULL,
 original_contact_id BIGINT NOT NULL, preview_key UUID NOT NULL, confirm_key UUID,
 payload_hash TEXT NOT NULL, body TEXT NOT NULL, rfc_bytes BYTEA CHECK(octet_length(rfc_bytes)<=131072), recipient TEXT NOT NULL, expected_version BIGINT NOT NULL,
 activity_seq BIGINT NOT NULL, session_id UUID NOT NULL, auth_generation BIGINT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('draft','queued','claimed','dispatching','retry_wait','failed','smtp_confirmed','uncertain','needs_review','cancelled')),
 message_id TEXT UNIQUE NOT NULL, parent_message_id TEXT NOT NULL, reference_ids TEXT[] NOT NULL DEFAULT '{}',
 expires_at TIMESTAMPTZ NOT NULL, claim_id UUID, lease_until TIMESTAMPTZ, attempts INTEGER NOT NULL DEFAULT 0,
 error_code TEXT, next_attempt_at TIMESTAMPTZ, dispatch_at TIMESTAMPTZ, smtp_confirmed_at TIMESTAMPTZ,
 duplicate_risk BOOLEAN NOT NULL DEFAULT false, retry_of_job_id UUID,
 retry_deadline TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()+interval '24 hours',
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
 UNIQUE(session_id,preview_key), UNIQUE(session_id,confirm_key)
);
CREATE INDEX contact_reply_claim ON contact_reply_jobs(state,next_attempt_at);
CREATE TABLE contact_reply_archives (
 job_id UUID PRIMARY KEY REFERENCES contact_reply_jobs(id) ON DELETE CASCADE,
 state TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ,
 claim_id UUID, lease_until TIMESTAMPTZ, error_code TEXT
);
CREATE TABLE telegram_outbox (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(), contact_id BIGINT REFERENCES contact_requests(id) ON DELETE CASCADE,
 event_type TEXT NOT NULL, activity_seq BIGINT, reply_job_id UUID REFERENCES contact_reply_jobs(id) ON DELETE SET NULL,
 observed_message_id UUID REFERENCES contact_messages(id) ON DELETE SET NULL,
 dedupe_key TEXT NOT NULL UNIQUE, disclosure_session_id UUID, disclosure_generation BIGINT,
 state TEXT NOT NULL DEFAULT 'pending', claim_id UUID, fence BIGINT, lease_until TIMESTAMPTZ,
 attempts INTEGER NOT NULL DEFAULT 0, next_attempt_at TIMESTAMPTZ, expires_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()+interval '24 hours',
 created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE mailbox_sync_state (
 mailbox TEXT NOT NULL, folder TEXT NOT NULL, uidvalidity BIGINT NOT NULL,
 live_uid BIGINT NOT NULL DEFAULT 0, backfill_uid BIGINT NOT NULL DEFAULT 0, backfill_high BIGINT NOT NULL DEFAULT 0, overlap_uid BIGINT NOT NULL DEFAULT 0,
 coverage JSONB NOT NULL DEFAULT '[]', claim_id UUID, lease_until TIMESTAMPTZ,
 updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(mailbox,folder)
);
CREATE TABLE mailbox_observations (
 mailbox TEXT NOT NULL, folder TEXT NOT NULL, uidvalidity BIGINT NOT NULL, uid BIGINT NOT NULL,
 message_id TEXT, digest TEXT, classification TEXT NOT NULL, contact_id BIGINT REFERENCES contact_requests(id) ON DELETE SET NULL,
 observed_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(), PRIMARY KEY(mailbox,folder,uidvalidity,uid)
);
CREATE OR REPLACE FUNCTION skm_telegram_contact_event() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE s telegram_auth_state; c telegram_config;
BEGIN
 IF TG_OP='DELETE' THEN
   UPDATE contact_reply_archives SET state='cancelled' WHERE job_id IN(SELECT id FROM contact_reply_jobs WHERE contact_id=OLD.id);
   UPDATE mailbox_observations SET message_id=NULL,contact_id=NULL WHERE contact_id=OLD.id;
   UPDATE contact_reply_jobs SET body='',recipient='',rfc_bytes=NULL,payload_hash='',parent_message_id='',reference_ids='{}',state=CASE WHEN state='smtp_confirmed' THEN 'smtp_confirmed' WHEN state IN('dispatching','uncertain') THEN 'uncertain' ELSE 'cancelled' END,
     error_code='CONTACT_DELETED',updated_at=clock_timestamp() WHERE contact_id=OLD.id;
   RETURN OLD;
 END IF;
 BEGIN
   SELECT * INTO c FROM telegram_config WHERE singleton;
   IF NOT c.enabled THEN RETURN NEW; END IF;
   INSERT INTO contact_conversations(contact_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
   SELECT * INTO s FROM telegram_auth_state WHERE singleton;
   INSERT INTO telegram_outbox(contact_id,event_type,activity_seq,dedupe_key,disclosure_session_id,disclosure_generation)
   VALUES(NEW.id,'new',1,'contact:'||NEW.id,
     CASE WHEN s.expires_at>clock_timestamp() AND (s.locked_until IS NULL OR s.locked_until<=clock_timestamp()) AND NOT s.time_frozen THEN s.session_id END,
     CASE WHEN s.expires_at>clock_timestamp() AND (s.locked_until IS NULL OR s.locked_until<=clock_timestamp()) AND NOT s.time_frozen THEN s.auth_generation END)
   ON CONFLICT DO NOTHING;
 EXCEPTION WHEN OTHERS THEN
   -- This optional projection must never prevent collection/old company mail.
   RETURN NEW;
 END;
 RETURN NEW;
END $$;
CREATE TRIGGER skm_telegram_contact_insert AFTER INSERT ON contact_requests FOR EACH ROW EXECUTE FUNCTION skm_telegram_contact_event();
CREATE TRIGGER skm_telegram_contact_delete BEFORE DELETE ON contact_requests FOR EACH ROW EXECUTE FUNCTION skm_telegram_contact_event();

-- Narrow, parameterized mail-worker operations; transactions do not cross network I/O.
CREATE FUNCTION skm_reply_claim() RETURNS SETOF contact_reply_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 UPDATE contact_reply_jobs SET state='uncertain',error_code='DISPATCH_LEASE_EXPIRED',updated_at=clock_timestamp()
   WHERE state='dispatching' AND lease_until<clock_timestamp();
 UPDATE contact_reply_jobs SET state=CASE WHEN attempts>=8 OR retry_deadline<=clock_timestamp() THEN 'failed' ELSE 'retry_wait' END,
   error_code=CASE WHEN attempts>=8 OR retry_deadline<=clock_timestamp() THEN 'RETRY_EXHAUSTED' ELSE error_code END,next_attempt_at=clock_timestamp(),updated_at=clock_timestamp()
   WHERE state='claimed' AND lease_until<clock_timestamp() AND dispatch_at IS NULL;
 UPDATE contact_reply_jobs SET state='failed',error_code='RETRY_EXHAUSTED',updated_at=clock_timestamp() WHERE state IN('queued','retry_wait') AND (attempts>=8 OR retry_deadline<=clock_timestamp());
 RETURN QUERY WITH candidates AS (
  SELECT j.id FROM contact_reply_jobs j,telegram_auth_state a,telegram_config c
   WHERE a.singleton AND c.singleton AND c.enabled AND NOT a.time_frozen
   AND a.expires_at>clock_timestamp() AND (a.locked_until IS NULL OR a.locked_until<=clock_timestamp())
   AND j.session_id=a.session_id AND j.auth_generation=a.auth_generation AND j.contact_id IS NOT NULL
   AND j.state IN('queued','retry_wait') AND j.next_attempt_at<=clock_timestamp() AND j.attempts<8
   AND j.retry_deadline>clock_timestamp() ORDER BY j.created_at LIMIT 8 FOR UPDATE OF j SKIP LOCKED)
 UPDATE contact_reply_jobs j SET state='claimed',claim_id=gen_random_uuid(),lease_until=clock_timestamp()+interval '60 seconds',attempts=attempts+1,dispatch_at=NULL,updated_at=clock_timestamp()
 FROM candidates WHERE j.id=candidates.id RETURNING j.*;
END $$;
CREATE FUNCTION skm_reply_dispatch(p_id UUID,p_claim UUID,p_rfc_bytes BYTEA DEFAULT NULL) RETURNS SETOF contact_reply_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j contact_reply_jobs; a telegram_auth_state; c telegram_config; v contact_conversations; recipient TEXT; contact_ref BIGINT;
BEGIN
 SELECT * INTO c FROM telegram_config WHERE singleton FOR SHARE;
 SELECT * INTO a FROM telegram_auth_state WHERE singleton FOR SHARE;
 SELECT contact_id INTO contact_ref FROM contact_reply_jobs WHERE id=p_id;
 IF contact_ref IS NOT NULL THEN PERFORM id FROM contact_requests WHERE id=contact_ref FOR UPDATE; END IF;
 SELECT * INTO j FROM contact_reply_jobs WHERE id=p_id FOR UPDATE;
 IF j.id IS NULL OR p_claim IS NULL OR j.claim_id IS DISTINCT FROM p_claim OR j.state<>'claimed' OR j.lease_until<=clock_timestamp() THEN RETURN; END IF;
 SELECT * INTO v FROM contact_conversations WHERE contact_id=j.contact_id FOR SHARE;
 SELECT to_jsonb(r)->>'email' INTO recipient FROM contact_requests r WHERE id=j.contact_id FOR SHARE;
 IF NOT c.enabled OR a.time_frozen OR a.expires_at IS NULL OR a.expires_at<=clock_timestamp() OR a.session_id IS DISTINCT FROM j.session_id
   OR a.auth_generation<>j.auth_generation OR a.locked_until>clock_timestamp() OR v.content_version IS DISTINCT FROM j.expected_version
   OR recipient IS DISTINCT FROM j.recipient THEN
  UPDATE contact_reply_jobs SET state='cancelled',error_code='ADMISSION_REJECTED',updated_at=clock_timestamp() WHERE id=p_id;RETURN;
 END IF;
 IF p_rfc_bytes IS NOT NULL AND octet_length(p_rfc_bytes)>131072 THEN RAISE EXCEPTION 'Payload bound'; END IF;
 RETURN QUERY UPDATE contact_reply_jobs SET state='dispatching',rfc_bytes=coalesce(rfc_bytes,p_rfc_bytes),dispatch_at=clock_timestamp(),updated_at=clock_timestamp() WHERE id=p_id RETURNING *;
END $$;
CREATE FUNCTION skm_reply_result(p_id UUID,p_claim UUID,p_outcome TEXT,p_error TEXT DEFAULT NULL) RETURNS BOOLEAN LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j contact_reply_jobs; a telegram_auth_state; current_seq BIGINT; contact_ref BIGINT;
BEGIN
 IF p_outcome IS NULL OR p_outcome NOT IN('smtp_confirmed','uncertain','retry_wait','failed') OR p_error IS NOT NULL AND p_error NOT IN('CONNECT_FAILED','SMTP_AUTH','RECIPIENT_REJECTED','SMTP_REJECTED','DATA_UNCERTAIN','ACK_UNCERTAIN','CONFIGURATION') THEN RAISE EXCEPTION 'Invalid result'; END IF;
 SELECT contact_id INTO contact_ref FROM contact_reply_jobs WHERE id=p_id;
 IF contact_ref IS NOT NULL THEN PERFORM id FROM contact_requests WHERE id=contact_ref FOR UPDATE; END IF;
 SELECT * INTO j FROM contact_reply_jobs WHERE id=p_id FOR UPDATE;
 IF j.id IS NULL OR j.claim_id IS DISTINCT FROM p_claim OR NOT (j.state IN('dispatching','uncertain') OR (j.state='claimed' AND p_outcome='failed')) THEN RETURN false; END IF;
 IF p_outcome='smtp_confirmed' THEN
   UPDATE contact_reply_jobs SET state='smtp_confirmed',smtp_confirmed_at=clock_timestamp(),updated_at=clock_timestamp(),error_code=NULL,lease_until=NULL WHERE id=p_id;
   IF j.contact_id IS NOT NULL THEN
     INSERT INTO contact_messages(contact_id,direction,source,message_id,parent_id,sender,recipient,body,body_hash,state,provenance)
       VALUES(j.contact_id,'outbound','company_reply',j.message_id,j.parent_message_id,'i@ooo-skmoscow.ru',j.recipient,j.body,j.payload_hash,'smtp_confirmed','smtp_acceptance') ON CONFLICT(message_id) DO NOTHING;
     UPDATE contact_conversations SET answered_through_seq=greatest(answered_through_seq,j.activity_seq),content_version=content_version+1,last_activity_at=clock_timestamp()
       WHERE contact_id=j.contact_id RETURNING activity_seq INTO current_seq;
     SELECT * INTO a FROM telegram_auth_state WHERE singleton;
     INSERT INTO telegram_outbox(contact_id,event_type,activity_seq,reply_job_id,dedupe_key,disclosure_session_id,disclosure_generation)
       VALUES(j.contact_id,'answered',current_seq,j.id,'reply:'||j.id,
       CASE WHEN a.session_id=j.session_id AND a.auth_generation=j.auth_generation AND a.expires_at>clock_timestamp() AND (a.locked_until IS NULL OR a.locked_until<=clock_timestamp()) AND NOT a.time_frozen THEN a.session_id END,
       CASE WHEN a.session_id=j.session_id AND a.auth_generation=j.auth_generation AND a.expires_at>clock_timestamp() AND (a.locked_until IS NULL OR a.locked_until<=clock_timestamp()) AND NOT a.time_frozen THEN a.auth_generation END) ON CONFLICT DO NOTHING;
     INSERT INTO contact_reply_archives(job_id) VALUES(j.id) ON CONFLICT DO NOTHING;
   END IF;
 ELSE
   UPDATE contact_reply_jobs SET state=CASE WHEN p_outcome='retry_wait' AND (attempts>=8 OR retry_deadline<=clock_timestamp()) THEN 'failed' ELSE p_outcome END,
     error_code=p_error,updated_at=clock_timestamp(),lease_until=NULL,
     next_attempt_at=CASE WHEN p_outcome='retry_wait' THEN clock_timestamp()+least(900,30*power(2,least(attempts,5))) * (0.8+random()*0.4) * interval '1 second' END WHERE id=p_id;
 END IF;
 RETURN true;
END $$;
CREATE FUNCTION skm_mail_observe(p_mailbox TEXT,p_folder TEXT,p_epoch BIGINT,p_uid BIGINT,p_message_id TEXT,p_digest TEXT,p_class TEXT,p_contact BIGINT,p_body TEXT,p_parent TEXT,p_direction TEXT) RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE added INTEGER; a telegram_auth_state; seq BIGINT; c telegram_config; changed BOOLEAN:=false; message_ref UUID; prior contact_messages;
BEGIN
 IF p_mailbox<>'i@ooo-skmoscow.ru' OR p_class NOT IN('inbound','sent_observed','own_archive','system','ambiguous','unmatched','poison','outside_window') OR octet_length(coalesce(p_body,''))>262144 OR length(p_message_id)>254 OR length(p_digest)>128 THEN RAISE EXCEPTION 'Invalid observation'; END IF;
 -- One bounded observation batch at a time avoids per-Message-ID lock-order
 -- cycles across folders. Contact rows precede evidence/conversation row locks.
 PERFORM pg_advisory_xact_lock(57065084);
 IF p_contact IS NOT NULL THEN PERFORM 1 FROM contact_requests WHERE id=p_contact FOR UPDATE; END IF;
 INSERT INTO mailbox_observations(mailbox,folder,uidvalidity,uid,message_id,digest,classification,contact_id)
   VALUES(p_mailbox,p_folder,p_epoch,p_uid,CASE WHEN p_contact IS NOT NULL THEN p_message_id END,p_digest,p_class,p_contact) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS added=ROW_COUNT;IF added=0 THEN RETURN false; END IF;
 IF p_class IN('inbound','sent_observed') AND p_contact IS NOT NULL AND p_body IS NOT NULL AND length(trim(p_body))>0 THEN
   INSERT INTO contact_messages(contact_id,direction,source,message_id,parent_id,sender,recipient,body,body_hash,state,provenance)
    SELECT p_contact,CASE WHEN p_class='inbound' THEN 'inbound' ELSE 'outbound' END,
      CASE WHEN p_class='inbound' THEN 'imap_inbound' ELSE 'imap_sent' END,p_message_id,p_parent,
      CASE WHEN p_class='inbound' THEN to_jsonb(r)->>'email' ELSE p_mailbox END,
      CASE WHEN p_class='inbound' THEN p_mailbox ELSE to_jsonb(r)->>'email' END,p_body,p_digest,
      CASE WHEN p_class='inbound' THEN 'received' ELSE 'sent_observed' END,'mailbox_observation' FROM contact_requests r WHERE r.id=p_contact ON CONFLICT(message_id) DO NOTHING RETURNING id INTO message_ref;
   GET DIAGNOSTICS added=ROW_COUNT;
   IF added=0 THEN
     -- ON CONFLICT can wait for an SMTP result not using our advisory lock;
     -- inspect the committed winner afterwards, never overwrite its evidence.
     SELECT * INTO prior FROM contact_messages WHERE message_id=p_message_id;
     IF FOUND AND (prior.contact_id IS DISTINCT FROM p_contact
       OR prior.direction IS DISTINCT FROM CASE WHEN p_class='inbound' THEN 'inbound' ELSE 'outbound' END
       OR prior.body IS DISTINCT FROM p_body OR prior.parent_id IS DISTINCT FROM p_parent
       OR (prior.provenance='mailbox_observation' AND prior.body_hash IS DISTINCT FROM p_digest)) THEN
       UPDATE mailbox_observations SET classification='ambiguous'
         WHERE mailbox=p_mailbox AND folder=p_folder AND uidvalidity=p_epoch AND uid=p_uid;
     END IF;
     RETURN false;
   END IF;
   IF added>0 THEN
     UPDATE contact_conversations SET activity_seq=activity_seq+CASE WHEN p_class='inbound' THEN 1 ELSE 0 END,
       answered_through_seq=CASE WHEN p_class='sent_observed' THEN activity_seq ELSE answered_through_seq END,
       content_version=content_version+1,last_activity_at=clock_timestamp() WHERE contact_id=p_contact RETURNING activity_seq INTO seq;
     SELECT * INTO a FROM telegram_auth_state WHERE singleton;SELECT * INTO c FROM telegram_config WHERE singleton;
     IF c.enabled THEN
       INSERT INTO telegram_outbox(contact_id,event_type,activity_seq,dedupe_key,disclosure_session_id,disclosure_generation,observed_message_id)
       VALUES(p_contact,CASE WHEN p_class='inbound' THEN 'new' ELSE 'answered' END,seq,'mail:'||p_digest,
         CASE WHEN a.expires_at>clock_timestamp() AND (a.locked_until IS NULL OR a.locked_until<=clock_timestamp()) AND NOT a.time_frozen THEN a.session_id END,
         CASE WHEN a.expires_at>clock_timestamp() AND (a.locked_until IS NULL OR a.locked_until<=clock_timestamp()) AND NOT a.time_frozen THEN a.auth_generation END,message_ref) ON CONFLICT DO NOTHING;
     END IF;changed:=true;
   END IF;
 ELSIF p_class='own_archive' AND p_contact IS NOT NULL THEN
   SELECT * INTO prior FROM contact_messages WHERE message_id=p_message_id;
   IF FOUND AND (prior.contact_id IS DISTINCT FROM p_contact OR prior.direction<>'outbound') THEN
     UPDATE mailbox_observations SET classification='ambiguous'
       WHERE mailbox=p_mailbox AND folder=p_folder AND uidvalidity=p_epoch AND uid=p_uid;
   END IF;
 END IF; RETURN changed;
END $$;
REVOKE ALL ON FUNCTION skm_reply_claim(),skm_reply_dispatch(UUID,UUID,BYTEA),skm_reply_result(UUID,UUID,TEXT,TEXT),skm_mail_observe(TEXT,TEXT,BIGINT,BIGINT,TEXT,TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT) FROM PUBLIC;

-- Existing maintenance can clean only fixed ephemeral classes, never inspect token/root/lock rows.
CREATE FUNCTION skm_telegram_cleanup(p_apply BOOLEAN,p_limit INTEGER) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE rule RECORD; n BIGINT; result JSONB:='{}';
BEGIN
 IF p_apply IS NULL OR p_limit IS NULL OR p_limit<1 OR p_limit>1000 THEN RAISE EXCEPTION 'Invalid cleanup bound'; END IF;
 FOR rule IN SELECT * FROM (VALUES
 ('telegram_capabilities','expires_at<clock_timestamp()-interval ''1 day'' AND (purpose<>''provision_egress_receipt'' OR NOT EXISTS(SELECT 1 FROM telegram_config c WHERE to_jsonb(c)->>''egress_pending_generation''=telegram_capabilities.context->>''generation''))'),
 ('telegram_launches','greatest(expires_at,proof_expires_at)<clock_timestamp()-interval ''1 day'''),
 ('telegram_mini_sessions','expires_at<clock_timestamp()-interval ''1 day'''),
 ('telegram_updates','created_at<clock_timestamp()-interval ''7 days'''),
 ('telegram_provision_grants','expires_at<clock_timestamp()-interval ''1 day'''),
 ('telegram_bootstrap','expires_at<clock_timestamp()-interval ''1 day'''),
 ('telegram_auth_challenges','expires_at<clock_timestamp()-interval ''1 day'''),
 ('telegram_outbox','state IN(''done'',''dead'') AND created_at<clock_timestamp()-interval ''30 days'''),
 ('totp_consumptions','created_at<clock_timestamp()-interval ''4 days''')
 ) AS rules(tab,predicate) LOOP
   IF p_apply THEN
     EXECUTE format('WITH removed AS(DELETE FROM %I WHERE ctid IN(SELECT ctid FROM %I WHERE %s LIMIT $1) RETURNING 1) SELECT count(*) FROM removed',rule.tab,rule.tab,rule.predicate) USING p_limit INTO n;
   ELSE
     EXECUTE format('SELECT count(*) FROM(SELECT 1 FROM %I WHERE %s LIMIT $1) bounded',rule.tab,rule.predicate) USING p_limit INTO n;
   END IF;
   result:=result||jsonb_build_object(rule.tab,n);
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION skm_telegram_cleanup(BOOLEAN,INTEGER) FROM PUBLIC;
