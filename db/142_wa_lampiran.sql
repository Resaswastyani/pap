-- AI Agent WhatsApp: lampiran file (semua format: gambar, PDF, dokumen, video, ...) di broadcast dan pesan chat.

ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS lampiran_nama VARCHAR(255) NULL AFTER pesan;
ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS lampiran_mime VARCHAR(150) NULL AFTER lampiran_nama;
ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS lampiran MEDIUMBLOB NULL AFTER lampiran_mime;   -- maks 15 MB

ALTER TABLE wa_messages MODIFY media_mime VARCHAR(150) NULL;
ALTER TABLE wa_messages ADD COLUMN IF NOT EXISTS media_nama VARCHAR(255) NULL AFTER media_mime;      -- nama file lampiran
