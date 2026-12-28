CREATE TABLE virkailija.session (
  cas_ticket_hash bytea PRIMARY KEY,
  timeout_at timestamptz NOT NULL
);
