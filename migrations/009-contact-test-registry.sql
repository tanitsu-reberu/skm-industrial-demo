-- Only the authenticated administrator can register a synthetic request.
-- Text supplied by a public visitor never enrolls a request for bulk removal.
CREATE TABLE contact_request_tests (
  contact_id BIGINT PRIMARY KEY REFERENCES contact_requests(id) ON DELETE CASCADE,
  marker TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
