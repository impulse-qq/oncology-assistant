-- Run as a dedicated migration role. The HTTP role is never an owner.
CREATE TABLE oa.libraries (
    id uuid PRIMARY KEY,
    graph_key bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    head bigint NOT NULL DEFAULT 0 CHECK (head >= 0),
    projected bigint CHECK (projected BETWEEN 0 AND head),
    created timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE oa.members (
    library uuid NOT NULL REFERENCES oa.libraries,
    actor uuid NOT NULL,
    token_hash text NOT NULL CHECK (length(token_hash)=64),
    access text NOT NULL CHECK (access IN ('reader','contributor','expert')),
    revoked timestamptz,
    created timestamptz NOT NULL DEFAULT now(),
    seen_at timestamptz,
    PRIMARY KEY (library,actor),
    UNIQUE(library,token_hash)
);

-- This is a discovery index of shared public identifiers. A reporting
-- relationship does not imply a clinical claim or a shared denominator.
CREATE TABLE oa.links (
    library uuid NOT NULL,
    id uuid NOT NULL,
    edge bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
    actor uuid NOT NULL,
    pmid bigint NOT NULL CHECK (pmid BETWEEN 1 AND 999999999999),
    study text NOT NULL CHECK (study ~ '^NCT[0-9]{8}$'),
    analysis text NOT NULL CHECK (analysis IN ('primary','subgroup','followup','secondary','other')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
    withdrawn boolean NOT NULL DEFAULT false,
    created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (library,id),
    FOREIGN KEY (library,actor) REFERENCES oa.members(library,actor)
);
CREATE INDEX by_paper ON oa.links(library,pmid) WHERE NOT withdrawn;
CREATE INDEX by_study ON oa.links(library,study) WHERE NOT withdrawn;

-- head is allocated under the library row lock. A committed cursor cannot
-- jump over another transaction's uncommitted change.
CREATE TABLE oa.changes (
    library uuid NOT NULL,
    seq bigint NOT NULL,
    event uuid NOT NULL,
    actor uuid NOT NULL,
    request_hash text NOT NULL,
    link uuid NOT NULL,
    revision integer NOT NULL,
    action text NOT NULL CHECK (action IN ('publish','withdraw')),
    created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(library,seq),
    UNIQUE(library,event),
    FOREIGN KEY(library,actor) REFERENCES oa.members(library,actor),
    FOREIGN KEY(library,link) REFERENCES oa.links(library,id)
);

CREATE TABLE oa.releases (
    release bigint PRIMARY KEY CHECK (release>0),
    digest text NOT NULL,
    manifest text NOT NULL,
    signature text NOT NULL,
    content text NOT NULL,
    created timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION oa.scope() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('oa.library',true),'')::uuid $$;
ALTER TABLE oa.libraries ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON oa.libraries USING (id=oa.scope());
ALTER TABLE oa.members ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON oa.members USING (
    library=oa.scope() AND token_hash=current_setting('oa.token_hash',true)
);
ALTER TABLE oa.links ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON oa.links USING (library=oa.scope());
ALTER TABLE oa.changes ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON oa.changes USING (library=oa.scope());
