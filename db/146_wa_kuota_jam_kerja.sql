-- AI Agent WhatsApp: pengaman nomor untuk broadcast / sapa prospek.
-- Kuota per nomor menghitung SEMUA pesan keluar (termasuk blasting manual dari HP); broadcast hanya di jam kerja kantor;
-- nomor mana yang boleh dipakai broadcast; jeda darurat otomatis bila gagal beruntun; personalisasi AI per penerima.

ALTER TABLE wa_numbers ADD COLUMN IF NOT EXISTS boleh_broadcast TINYINT(1) NOT NULL DEFAULT 1 AFTER auto_reply;
ALTER TABLE wa_numbers ADD COLUMN IF NOT EXISTS kuota_jam SMALLINT UNSIGNED NOT NULL DEFAULT 25 AFTER boleh_broadcast;
ALTER TABLE wa_numbers ADD COLUMN IF NOT EXISTS kuota_hari SMALLINT UNSIGNED NOT NULL DEFAULT 150 AFTER kuota_jam;
ALTER TABLE wa_numbers ADD COLUMN IF NOT EXISTS jeda_sampai DATETIME NULL AFTER kuota_hari;            -- jeda darurat broadcast
ALTER TABLE wa_numbers ADD COLUMN IF NOT EXISTS jeda_alasan VARCHAR(255) NULL AFTER jeda_sampai;

ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS personalisasi TINYINT(1) NOT NULL DEFAULT 0 AFTER pesan;
ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS jenis ENUM('broadcast','sapa') NOT NULL DEFAULT 'broadcast' AFTER number_id;

-- Jam kerja kantor (WIB): "hari-hari jam-jam" per baris, 1 = Senin ... 7 = Minggu
INSERT IGNORE INTO wa_settings (k, v) VALUES ('jam_kerja', '1-5 09:00-17:00\n6 09:00-14:00');
-- Jeda antar pesan broadcast dinaikkan (acak 80-140% dari nilai ini)
UPDATE wa_settings SET v = '45' WHERE k = 'broadcast_jeda_detik' AND CAST(v AS UNSIGNED) < 45;
