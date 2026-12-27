-- When a client loses a publish response, withdrawal can arrive first.
-- Remember the opaque ID even if there is no publication to delete.
CREATE TABLE oa.cancellations (
    library uuid NOT NULL,
    id uuid NOT NULL,
    event uuid NOT NULL,
    actor uuid NOT NULL,
    created timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(library,id),
    UNIQUE(library,event),
    FOREIGN KEY(library,actor) REFERENCES oa.members(library,actor)
);
ALTER TABLE oa.cancellations ENABLE ROW LEVEL SECURITY;
CREATE POLICY scoped ON oa.cancellations USING (library=oa.scope());
