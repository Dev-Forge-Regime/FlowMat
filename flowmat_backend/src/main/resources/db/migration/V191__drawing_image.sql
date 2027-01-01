-- Files that a drawing's underlays show (docs/architecture/adr/ADR-042-drawing-layer-element-changes.md, "밑그림 파일").
-- A file belongs to a project: every drawing of it can show it. Rows are added and never changed or removed.
CREATE TABLE drawing_image (
    image_id varchar(50) PRIMARY KEY,
    project_id varchar(50) NOT NULL REFERENCES project(project_id),
    workflow_id varchar(50) NOT NULL REFERENCES workflow(workflow_id),
    storage_type varchar(10) NOT NULL CHECK (storage_type IN ('local','s3')),
    storage_key varchar(500) NOT NULL,
    file_name varchar(255) NOT NULL,
    content_type varchar(100) NOT NULL CHECK (content_type IN ('image/png','image/jpeg')),
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    sha256 varchar(64) NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
    created_by varchar(50),
    created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
