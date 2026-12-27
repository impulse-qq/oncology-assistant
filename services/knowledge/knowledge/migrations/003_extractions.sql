-- An explicit administrative permission generation always precedes use.
ALTER TABLE oa.libraries
  ADD allow_ai boolean NOT NULL DEFAULT false,
  ADD ai_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE oa.workers (
    login name NOT NULL,
    library uuid NOT NULL REFERENCES oa.libraries,
    PRIMARY KEY(login,library)
);
ALTER TABLE oa.workers ENABLE ROW LEVEL SECURITY;
CREATE POLICY assigned ON oa.workers USING (login=current_user);
CREATE FUNCTION oa.assigned() RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT EXISTS (SELECT FROM oa.workers WHERE login=current_user AND library=oa.scope()) $$;
CREATE POLICY worker_access ON oa.members USING(library=oa.scope() AND oa.assigned());

CREATE TABLE oa.extractions (
    library uuid NOT NULL,
    id uuid NOT NULL,
    actor uuid NOT NULL,
    request_hash text NOT NULL,
    policy text NOT NULL,
    input_hash text NOT NULL,
    state text NOT NULL CHECK (state IN ('queued','sending','uncertain','invalid','empty','waiting','closing','reviewed','stopped','expired','stale')),
    revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
    calls integer NOT NULL DEFAULT 0 CHECK(calls BETWEEN 0 AND 1),
    packet jsonb,
    result jsonb,
    votes jsonb NOT NULL DEFAULT '[]',
    created timestamptz NOT NULL DEFAULT now(),
    sent timestamptz,
    expires timestamptz NOT NULL,
    PRIMARY KEY(library,id),
    FOREIGN KEY(library,actor) REFERENCES oa.members(library,actor)
);
CREATE INDEX ai_queue ON oa.extractions(library,state,created);
CREATE INDEX ai_limit ON oa.extractions(library,actor,created);
CREATE UNIQUE INDEX ai_request ON oa.extractions(library,actor,request_hash)
    WHERE state NOT IN ('stopped','expired','stale');
CREATE TABLE oa.ai_events (
    library uuid NOT NULL,
    job uuid NOT NULL,
    revision integer NOT NULL,
    action text NOT NULL,
    actor uuid,
    event uuid,
    created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(library,job,revision),
    UNIQUE(library,event),
    FOREIGN KEY(library,job) REFERENCES oa.extractions(library,id)
);
ALTER TABLE oa.extractions ENABLE ROW LEVEL SECURITY;
CREATE POLICY reviewer ON oa.extractions USING (
    library=oa.scope() AND (
      oa.assigned() OR EXISTS(SELECT FROM oa.members m WHERE m.library=oa.scope()
        AND m.revoked IS NULL AND (m.actor=extractions.actor OR m.access='expert'))
    )
);
ALTER TABLE oa.ai_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY readable ON oa.ai_events USING (
    library=oa.scope() AND EXISTS(SELECT FROM oa.extractions j WHERE j.library=oa.scope() AND j.id=ai_events.job)
);
