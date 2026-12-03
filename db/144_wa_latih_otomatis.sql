-- Latih AI otomatis tiap hari: balasan tim (manual dari inbox / dari HP) dipelajari sebagai contoh.
-- message_id = pesan tim pertama dari balasan itu, agar setiap balasan hanya dipelajari sekali.

ALTER TABLE wa_examples ADD COLUMN IF NOT EXISTS message_id INT UNSIGNED NULL AFTER catatan;
ALTER TABLE wa_examples ADD UNIQUE KEY IF NOT EXISTS uq_wa_examples_message (message_id);

INSERT IGNORE INTO wa_settings (k, v) VALUES ('latih_otomatis', '1');
