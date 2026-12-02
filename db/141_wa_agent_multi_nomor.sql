-- AI Agent WhatsApp: banyak nomor (mis. 4 nomor Marketing). Tiap nomor ditautkan sendiri (scan QR), punya sales pemilik
-- (janji temu dari nomor itu masuk Jadwal Visit sales tsb) dan pengaturan balas otomatis sendiri.
-- Kontak dipisah per nomor: chat customer yang sama ke dua nomor berbeda = dua percakapan.

CREATE TABLE IF NOT EXISTS wa_numbers (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama        VARCHAR(100) NOT NULL,
  sales_id    INT UNSIGNED NULL,                    -- pemilik nomor: penerima janji temu dari nomor ini
  phone       VARCHAR(20)  NULL,                    -- terisi otomatis saat nomor tersambung
  auto_reply  TINYINT(1)   NOT NULL DEFAULT 0,
  aktif       TINYINT(1)   NOT NULL DEFAULT 1,      -- nonaktif: sesi WhatsApp di gateway dihentikan
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  CONSTRAINT fk_wa_number_sales FOREIGN KEY (sales_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4 nomor Marketing; nomor 1 mewarisi pengaturan balas otomatis & sales default sebelumnya
INSERT INTO wa_numbers (id, nama, sales_id, auto_reply)
SELECT 1, 'Marketing 1',
  (SELECT u.id FROM users u WHERE u.id = (SELECT CAST(v AS UNSIGNED) FROM wa_settings WHERE k = 'default_sales_id')),
  COALESCE((SELECT v = '1' FROM wa_settings WHERE k = 'auto_reply'), 0)
WHERE NOT EXISTS (SELECT 1 FROM wa_numbers WHERE id = 1);
INSERT INTO wa_numbers (id, nama) SELECT 2, 'Marketing 2' WHERE NOT EXISTS (SELECT 1 FROM wa_numbers WHERE id = 2);
INSERT INTO wa_numbers (id, nama) SELECT 3, 'Marketing 3' WHERE NOT EXISTS (SELECT 1 FROM wa_numbers WHERE id = 3);
INSERT INTO wa_numbers (id, nama) SELECT 4, 'Marketing 4' WHERE NOT EXISTS (SELECT 1 FROM wa_numbers WHERE id = 4);

-- Kontak per nomor (data lama = nomor 1)
ALTER TABLE wa_contacts ADD COLUMN IF NOT EXISTS number_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id;
ALTER TABLE wa_contacts DROP INDEX IF EXISTS uq_wa_contact_jid;
ALTER TABLE wa_contacts ADD UNIQUE KEY IF NOT EXISTS uq_wa_contact_number_jid (number_id, jid);
ALTER TABLE wa_contacts ADD CONSTRAINT fk_wa_contact_number FOREIGN KEY IF NOT EXISTS (number_id) REFERENCES wa_numbers (id);

-- Id pesan unik per kontak (dua nomor PAP yang saling chat menerima id pesan yang sama)
ALTER TABLE wa_messages DROP INDEX IF EXISTS uq_wa_msg_waid;
ALTER TABLE wa_messages ADD UNIQUE KEY IF NOT EXISTS uq_wa_msg_contact_waid (contact_id, wa_id);

-- Broadcast dikirim dari satu nomor; link UTM mengarah ke satu nomor
ALTER TABLE wa_broadcasts ADD COLUMN IF NOT EXISTS number_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id;
ALTER TABLE wa_links ADD COLUMN IF NOT EXISTS number_id INT UNSIGNED NOT NULL DEFAULT 1 AFTER id;
