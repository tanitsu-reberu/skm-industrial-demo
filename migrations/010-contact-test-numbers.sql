-- A trusted server-only test flag selects its own counter. IDs never change.
LOCK TABLE contact_requests IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE contact_requests ADD COLUMN is_test BOOLEAN NOT NULL DEFAULT false;
UPDATE contact_requests r SET is_test=true FROM contact_request_tests t
WHERE t.contact_id=r.id AND left(r.comment,length(t.marker))=t.marker;
DROP INDEX contact_public_number_unique;
CREATE UNIQUE INDEX contact_public_number_unique ON contact_requests(is_test,public_number);
CREATE TABLE contact_test_number_counter (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  last_value BIGINT NOT NULL CHECK (last_value >= 0)
);
INSERT INTO contact_test_number_counter SELECT true,coalesce(max(public_number),0) FROM contact_requests WHERE is_test;
CREATE OR REPLACE FUNCTION skm_contact_public_number() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.public_number IS DISTINCT FROM OLD.public_number OR NEW.is_test IS DISTINCT FROM OLD.is_test THEN
      RAISE EXCEPTION 'Contact public number and kind are immutable';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.public_number IS NOT NULL THEN RAISE EXCEPTION 'Contact public number is allocated by the database'; END IF;
  IF NEW.is_test THEN
    UPDATE contact_test_number_counter SET last_value=last_value+1 WHERE singleton RETURNING last_value INTO NEW.public_number;
  ELSE
    UPDATE contact_public_number_counter SET last_value=last_value+1 WHERE singleton RETURNING last_value INTO NEW.public_number;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contact public counter is missing'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER contact_public_number_update ON contact_requests;
CREATE TRIGGER contact_public_number_update BEFORE UPDATE OF public_number,is_test ON contact_requests FOR EACH ROW EXECUTE FUNCTION skm_contact_public_number();
CREATE TRIGGER contact_test_counter_guard BEFORE UPDATE OR DELETE ON contact_test_number_counter FOR EACH ROW EXECUTE FUNCTION skm_contact_counter_guard();
CREATE FUNCTION skm_contact_test_registry_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM contact_requests WHERE id=NEW.contact_id AND is_test AND left(comment,length(NEW.marker))=NEW.marker) THEN
    RAISE EXCEPTION 'Only server-created tests can be registered';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contact_test_registry_guard BEFORE INSERT OR UPDATE ON contact_request_tests FOR EACH ROW EXECUTE FUNCTION skm_contact_test_registry_guard();
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='skm_site_mail') THEN
    GRANT SELECT(is_test) ON contact_requests TO skm_site_mail;
  END IF;
END $$;
