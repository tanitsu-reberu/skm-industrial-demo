-- Operator reviewed installation only. Existing skm_site_mail role/grants untouched.
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skm_site_reply') THEN CREATE ROLE skm_site_reply LOGIN; END IF; END $$;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skm_site_imap') THEN CREATE ROLE skm_site_imap LOGIN; END IF; END $$;
GRANT CONNECT ON DATABASE skm_site TO skm_site_reply,skm_site_imap;
GRANT USAGE ON SCHEMA public TO skm_site_reply,skm_site_imap;
GRANT EXECUTE ON FUNCTION skm_reply_claim(),skm_reply_dispatch(UUID,UUID,BYTEA),skm_reply_result(UUID,UUID,TEXT,TEXT) TO skm_site_reply;
GRANT SELECT(id,email) ON contact_requests TO skm_site_imap;
GRANT SELECT(message_id,contact_id) ON contact_messages TO skm_site_imap;
GRANT SELECT(id,contact_id,message_id,recipient,state,body,parent_message_id,reference_ids,created_at,rfc_bytes) ON contact_reply_jobs TO skm_site_imap;
GRANT SELECT,INSERT,UPDATE ON mailbox_sync_state TO skm_site_imap;
GRANT EXECUTE ON FUNCTION skm_mail_observe(TEXT,TEXT,BIGINT,BIGINT,TEXT,TEXT,TEXT,BIGINT,TEXT,TEXT,TEXT) TO skm_site_imap;
GRANT SELECT,UPDATE ON contact_reply_archives TO skm_site_imap;
GRANT SELECT ON mailbox_observations TO skm_site_imap;

DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skm_site_maintenance') THEN
  GRANT EXECUTE ON FUNCTION skm_telegram_cleanup(BOOLEAN,INTEGER) TO skm_site_maintenance;
 END IF;
END $$;
