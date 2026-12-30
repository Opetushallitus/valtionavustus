ALTER TABLE virkailija.payment_batches ADD COLUMN send_progress_at timestamptz;

UPDATE virkailija.payment_batches SET send_progress_at = now() WHERE send_status = 'sending';
