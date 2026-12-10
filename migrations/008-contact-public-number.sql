-- Stored public numbers are presentation identifiers; internal PKs never change.
LOCK TABLE contact_requests IN SHARE ROW EXCLUSIVE MODE;
ALTER TABLE contact_requests ADD COLUMN public_number BIGINT;
WITH ordered AS (
  SELECT id, row_number() OVER (ORDER BY created_at, id) AS number FROM contact_requests
)
UPDATE contact_requests r SET public_number = ordered.number FROM ordered WHERE r.id = ordered.id;
ALTER TABLE contact_requests ALTER COLUMN public_number SET NOT NULL;
ALTER TABLE contact_requests ADD CONSTRAINT contact_public_number_positive CHECK (public_number > 0);
CREATE UNIQUE INDEX contact_public_number_unique ON contact_requests(public_number);
CREATE TABLE contact_public_number_counter (
  singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
  last_value BIGINT NOT NULL CHECK (last_value >= 0)
);
INSERT INTO contact_public_number_counter(singleton,last_value)
SELECT true,coalesce(max(public_number),0) FROM contact_requests;
CREATE FUNCTION skm_contact_public_number() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF NEW.public_number IS DISTINCT FROM OLD.public_number THEN
      RAISE EXCEPTION 'Contact public number is immutable';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.public_number IS NOT NULL THEN
    RAISE EXCEPTION 'Contact public number is allocated by the database';
  END IF;
  UPDATE contact_public_number_counter SET last_value=last_value+1 WHERE singleton RETURNING last_value INTO NEW.public_number;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contact public counter is missing'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contact_public_number_insert BEFORE INSERT ON contact_requests FOR EACH ROW EXECUTE FUNCTION skm_contact_public_number();
CREATE TRIGGER contact_public_number_update BEFORE UPDATE OF public_number ON contact_requests FOR EACH ROW EXECUTE FUNCTION skm_contact_public_number();
CREATE FUNCTION skm_contact_counter_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Contact public counter cannot be deleted'; END IF;
  IF NEW.last_value < OLD.last_value OR NEW.singleton IS DISTINCT FROM OLD.singleton THEN
    RAISE EXCEPTION 'Contact public counter cannot move backwards';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER contact_public_counter_guard BEFORE UPDATE OR DELETE ON contact_public_number_counter FOR EACH ROW EXECUTE FUNCTION skm_contact_counter_guard();
