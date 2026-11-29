-- V151: The modules a project turns on (docs/architecture/adr/ADR-059-editions.md). A project with no row has everything on,
-- so every project made before this keeps working as it did. MES needs process flows, and at least one module is on.
CREATE TABLE project_edition (
    project_id varchar(50) PRIMARY KEY REFERENCES project(project_id),
    erp_enabled boolean NOT NULL,
    mes_enabled boolean NOT NULL,
    flow_enabled boolean NOT NULL,
    version bigint NOT NULL,
    updated_by varchar(50) NOT NULL,
    updated_at timestamptz NOT NULL,
    CONSTRAINT ck_project_edition_mes_needs_flow CHECK (NOT mes_enabled OR flow_enabled),
    CONSTRAINT ck_project_edition_some CHECK (erp_enabled OR mes_enabled OR flow_enabled)
);
