-- ERP phase 2, review fix 5: a document keeps the logo it was issued with.
--
-- The logo was read from the company's row when a document was opened, so an old receipt
-- reprinted after the owner changed the logo showed the new one. Now every version of the logo
-- is kept (insert-only), and each document records, when it is issued, which version it carried
-- (or that it carried none). An old document reprints as it was issued.
--
--   company_logos            every logo the company has used: insert and read only, never changed.
--   organizations.logo_id    the version in use now (organizations.logo stays the picture itself).
--   <document>.logo_id       the version the document was issued with (NULL: issued with no logo).
--   <document>.identity_kept true when the identity was recorded at issue. FALSE marks a document
--                            issued before this migration: nobody knows which logo it carried, so
--                            its page shows today's logo and says so. It can never be set later.
--
-- The stamp is written by the database when the row is inserted (a return: when it is posted),
-- from the company's current logo, whatever the application sends, and cannot be changed after.
-- No accounting entry, amount or issued text is touched.
CREATE TABLE company_logos (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id     uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  sha256     text NOT NULL,
  logo       text NOT NULL CHECK (length(logo) <= 280000 AND logo ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$'),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, sha256),
  UNIQUE (org_id, id)
);
ALTER TABLE company_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE company_logos FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON company_logos USING (org_id = app_current_org()) WITH CHECK (org_id = app_current_org());
GRANT SELECT, INSERT ON company_logos TO lafta_app;

ALTER TABLE organizations ADD COLUMN logo_id uuid;
ALTER TABLE organizations ADD FOREIGN KEY (id, logo_id) REFERENCES company_logos (org_id, id);

-- The logo each company uses now becomes its first kept version.
ALTER TABLE organizations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE company_logos NO FORCE ROW LEVEL SECURITY;
INSERT INTO company_logos (org_id, sha256, logo)
SELECT id, encode(sha256(convert_to(logo, 'UTF8')), 'hex'), logo FROM organizations WHERE logo IS NOT NULL;
UPDATE organizations o SET logo_id = l.id FROM company_logos l WHERE l.org_id = o.id AND o.logo IS NOT NULL;
ALTER TABLE company_logos FORCE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
-- The picture and its version always move together.
ALTER TABLE organizations ADD CONSTRAINT organizations_logo_version CHECK ((logo IS NULL) = (logo_id IS NULL));

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_sales', 'invoices', 'return_documents', 'receipts'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN logo_id uuid', t);
    EXECUTE format('ALTER TABLE %I ADD COLUMN identity_kept boolean NOT NULL DEFAULT false', t);
    EXECUTE format('ALTER TABLE %I ADD FOREIGN KEY (org_id, logo_id) REFERENCES company_logos (org_id, id)', t);
    EXECUTE format('ALTER TABLE %I ADD CHECK (identity_kept OR logo_id IS NULL)', t);
  END LOOP;
END $$;

CREATE FUNCTION app_stamp_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF TG_TABLE_NAME = 'return_documents' THEN
      -- A return is a draft first; its note is issued when it is posted.
      NEW.logo_id := NULL; NEW.identity_kept := false;
    ELSE
      NEW.logo_id := (SELECT logo_id FROM organizations WHERE id = NEW.org_id);
      NEW.identity_kept := true;
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.identity_kept THEN
    IF NEW.logo_id IS DISTINCT FROM OLD.logo_id OR NOT NEW.identity_kept THEN
      RAISE EXCEPTION 'the identity a document was issued with cannot change' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'return_documents' AND NEW.status = 'posted' AND OLD.status <> 'posted' THEN
    NEW.logo_id := (SELECT logo_id FROM organizations WHERE id = NEW.org_id);
    NEW.identity_kept := true;
  ELSE
    -- Issued before identities were kept (or not issued yet): it cannot be claimed afterwards.
    NEW.logo_id := NULL; NEW.identity_kept := false;
  END IF;
  RETURN NEW;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pos_sales', 'invoices', 'return_documents', 'receipts'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION app_stamp_identity()', t || '_identity', t);
  END LOOP;
END $$;
