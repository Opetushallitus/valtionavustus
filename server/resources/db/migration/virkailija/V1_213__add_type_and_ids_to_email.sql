ALTER TABLE virkailija.email
  ADD COLUMN email_type       virkailija.email_type,
  ADD COLUMN avustushaku_id   integer REFERENCES hakija.avustushaut (id),
  ADD COLUMN hakemus_id       integer REFERENCES virkailija.hakemus (id),
  ADD COLUMN muutoshakemus_id integer REFERENCES virkailija.muutoshakemus (id);

CREATE INDEX idx_email_event_email_id ON virkailija.email_event (email_id);

-- Type and ids come from the first attempt, because retries lose the ids
UPDATE virkailija.email e
SET email_type       = first_event.email_type,
    avustushaku_id   = first_event.avustushaku_id,
    hakemus_id       = first_event.hakemus_id,
    muutoshakemus_id = first_event.muutoshakemus_id
FROM (
  SELECT DISTINCT ON (email_id) *
  FROM virkailija.email_event
  ORDER BY email_id, id
) first_event
WHERE first_event.email_id = e.id;

-- Some senders stored the hakemus without its avustushaku
UPDATE virkailija.email e
SET avustushaku_id = h.avustushaku
FROM hakija.hakemukset h
WHERE h.id = e.hakemus_id
  AND e.avustushaku_id IS NULL;

ALTER TABLE virkailija.email
  ADD CONSTRAINT email_hakemus_has_avustushaku
    CHECK (hakemus_id IS NULL OR avustushaku_id IS NOT NULL),
  ADD CONSTRAINT email_muutoshakemus_has_hakemus
    CHECK (muutoshakemus_id IS NULL OR hakemus_id IS NOT NULL);
