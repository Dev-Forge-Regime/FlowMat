-- A draft node made from a domain pack's node type (docs/architecture/adr/ADR-083-domain-pack-format.md).
-- Publication pins the pack's version; the node's ports, settings and executor are its own rows as before.
CREATE TABLE process_pack_node (
    process_id varchar(50) PRIMARY KEY REFERENCES process(process_id),
    pack_id varchar(100) NOT NULL,
    node_type_id varchar(100) NOT NULL,
    pack_version varchar(30) NOT NULL,
    created_by varchar(50) NOT NULL,
    created_at timestamptz NOT NULL
);
