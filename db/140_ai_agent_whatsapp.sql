-- AI Agent WhatsApp (menu khusus divisi IT): chat WhatsApp lewat gateway Baileys, label chat otomatis (Gemini),
-- atribusi UTM lewat link pelacak, janji temu -> Jadwal Visit / Prospek, tiket (komplain -> Kendala Customer, tanya order),
-- konfirmasi pembayaran dari bukti transfer BCA / QRIS (dicocokkan dengan faktur Accurate, hanya baca), broadcast terjadwal.

CREATE TABLE IF NOT EXISTS wa_contacts (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  jid             VARCHAR(80)  NOT NULL,              -- id chat WhatsApp (bisa @lid atau @s.whatsapp.net)
  phone           VARCHAR(20)  NULL,                  -- 62xxxxxxxx bila diketahui
  nama            VARCHAR(150) NULL,                  -- nama diisi tim / AI
  push_name       VARCHAR(150) NULL,                  -- nama profil WhatsApp
  customer_id     INT UNSIGNED NULL,
  prospect_id     INT UNSIGNED NULL,
  label           VARCHAR(40)  NULL,                  -- label terakhir dari AI / tim
  utm_source      VARCHAR(100) NULL,
  utm_medium      VARCHAR(100) NULL,
  utm_campaign    VARCHAR(150) NULL,
  utm_content     VARCHAR(150) NULL,
  utm_term        VARCHAR(150) NULL,
  link_id         INT UNSIGNED NULL,                  -- link pelacak yang dipakai pertama kali
  opt_out         TINYINT(1)   NOT NULL DEFAULT 0,    -- balas STOP: tidak ikut broadcast
  ai_paused       TINYINT(1)   NOT NULL DEFAULT 0,    -- AI tidak membalas otomatis (ditangani manusia)
  unread          INT UNSIGNED NOT NULL DEFAULT 0,
  last_message_at DATETIME     NULL,
  last_in_at      DATETIME     NULL,
  last_preview    VARCHAR(255) NULL,
  created_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_contact_jid (jid),
  KEY idx_wa_contact_phone (phone),
  KEY idx_wa_contact_last (last_message_at),
  KEY idx_wa_contact_label (label),
  CONSTRAINT fk_wa_contact_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_wa_contact_prospect FOREIGN KEY (prospect_id) REFERENCES prospects (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wa_messages (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  contact_id  INT UNSIGNED NOT NULL,
  wa_id       VARCHAR(100) NULL,                      -- id pesan WhatsApp
  arah        ENUM('in','out') NOT NULL,
  sumber      ENUM('customer','ai','manual','broadcast','hp') NOT NULL DEFAULT 'customer',
  teks        TEXT         NULL,
  media_mime  VARCHAR(80)  NULL,
  media       MEDIUMBLOB   NULL,                      -- gambar (mis. bukti transfer), maks 5 MB
  label       VARCHAR(40)  NULL,
  ai_json     TEXT         NULL,                      -- hasil analisa AI (label, isian, tindakan)
  status      VARCHAR(20)  NULL,                      -- out: terkirim / gagal
  error       VARCHAR(255) NULL,
  created_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_msg_waid (wa_id),
  KEY idx_wa_msg_contact (contact_id, id),
  CONSTRAINT fk_wa_msg_contact FOREIGN KEY (contact_id) REFERENCES wa_contacts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Link pelacak UTM: /wa/<kode>?... -> wa.me dengan pesan berisi kode, chat pertama mendapat atribusi UTM
CREATE TABLE IF NOT EXISTS wa_links (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(20)  NOT NULL,
  nama         VARCHAR(150) NOT NULL,
  utm_source   VARCHAR(100) NOT NULL,
  utm_medium   VARCHAR(100) NULL,
  utm_campaign VARCHAR(150) NULL,
  utm_content  VARCHAR(150) NULL,
  utm_term     VARCHAR(150) NULL,
  pesan_awal   VARCHAR(500) NULL,
  klik         INT UNSIGNED NOT NULL DEFAULT 0,
  aktif        TINYINT(1)   NOT NULL DEFAULT 1,
  created_by   INT UNSIGNED NULL,
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_link_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Tiket dari chat: janji temu (-> Jadwal Visit), komplain (-> Kendala Customer), tanya order / pengiriman, pembayaran
CREATE TABLE IF NOT EXISTS wa_tickets (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nomor       VARCHAR(30)  NOT NULL,                  -- WA-2026-0001
  contact_id  INT UNSIGNED NOT NULL,
  message_id  INT UNSIGNED NULL,
  jenis       ENUM('janji_temu','komplain','order','pembayaran','lainnya') NOT NULL,
  judul       VARCHAR(200) NOT NULL,
  detail      TEXT         NULL,
  jadwal      DATETIME     NULL,                      -- janji temu
  status      ENUM('baru','diproses','selesai','batal') NOT NULL DEFAULT 'baru',
  visit_id    INT UNSIGNED NULL,
  complaint_id INT UNSIGNED NULL,
  assigned_to INT UNSIGNED NULL,
  catatan     TEXT         NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_ticket_nomor (nomor),
  KEY idx_wa_ticket_status (status, jenis),
  CONSTRAINT fk_wa_ticket_contact FOREIGN KEY (contact_id) REFERENCES wa_contacts (id) ON DELETE CASCADE,
  CONSTRAINT fk_wa_ticket_visit FOREIGN KEY (visit_id) REFERENCES visits (id) ON DELETE SET NULL,
  CONSTRAINT fk_wa_ticket_complaint FOREIGN KEY (complaint_id) REFERENCES customer_complaints (id) ON DELETE SET NULL,
  CONSTRAINT fk_wa_ticket_user FOREIGN KEY (assigned_to) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bukti bayar (transfer BCA / QRIS) dibaca AI; dicocokkan dengan faktur Accurate (owing), diverifikasi manusia
CREATE TABLE IF NOT EXISTS wa_payments (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  contact_id    INT UNSIGNED NOT NULL,
  message_id    INT UNSIGNED NULL,
  nominal       DECIMAL(18,2) NULL,
  tanggal       DATE         NULL,
  bank          VARCHAR(80)  NULL,
  referensi     VARCHAR(120) NULL,
  pengirim      VARCHAR(150) NULL,
  customer_id   INT UNSIGNED NULL,
  faktur_number VARCHAR(80)  NULL,                    -- faktur Accurate yang cocok (saran AI / dipilih tim)
  faktur_owing  DECIMAL(18,2) NULL,
  status        ENUM('menunggu','terverifikasi','ditolak') NOT NULL DEFAULT 'menunggu',
  catatan       VARCHAR(500) NULL,
  verified_by   INT UNSIGNED NULL,
  verified_at   DATETIME     NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wa_pay_status (status, created_at),
  CONSTRAINT fk_wa_pay_contact FOREIGN KEY (contact_id) REFERENCES wa_contacts (id) ON DELETE CASCADE,
  CONSTRAINT fk_wa_pay_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wa_broadcasts (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nama        VARCHAR(150) NOT NULL,
  pesan       TEXT         NOT NULL,
  target      VARCHAR(500) NULL,                      -- JSON filter: { label, sumber }
  status      ENUM('draft','berjalan','selesai','dibatalkan') NOT NULL DEFAULT 'draft',
  total       INT UNSIGNED NOT NULL DEFAULT 0,
  terkirim    INT UNSIGNED NOT NULL DEFAULT 0,
  gagal       INT UNSIGNED NOT NULL DEFAULT 0,
  created_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  started_at  DATETIME     NULL,
  finished_at DATETIME     NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wa_broadcast_recipients (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  broadcast_id INT UNSIGNED NOT NULL,
  contact_id   INT UNSIGNED NOT NULL,
  status       ENUM('antri','terkirim','gagal','lewat') NOT NULL DEFAULT 'antri',
  error        VARCHAR(255) NULL,
  sent_at      DATETIME     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_bc_rcpt (broadcast_id, contact_id),
  KEY idx_wa_bc_queue (status, broadcast_id),
  CONSTRAINT fk_wa_bc_rcpt_bc FOREIGN KEY (broadcast_id) REFERENCES wa_broadcasts (id) ON DELETE CASCADE,
  CONSTRAINT fk_wa_bc_rcpt_contact FOREIGN KEY (contact_id) REFERENCES wa_contacts (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS wa_settings (
  k          VARCHAR(60)  NOT NULL,
  v          MEDIUMTEXT   NULL,
  updated_at DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (k)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO wa_settings (k, v) VALUES ('auto_reply', '0'), ('broadcast_jeda_detik', '20');

-- Menu khusus divisi IT
INSERT IGNORE INTO division_menus (division_id, menu_key) SELECT d.id, 'wa-agent' FROM divisions d WHERE d.code = 'staff_it';

-- Notifikasi AI Agent WhatsApp
ALTER TABLE notifications MODIFY type ENUM('meeting_baru','meeting_diubah','meeting_reminder','planning_pic','planning_baru','sistem','prospek_baru','visit_reminder','followup_due','sample_update','desain_update','repeat_order','pembayaran','quotation','perbaikan_mesin','perawatan_mesin','stok_sparepart','pengajuan_pembelian','tiket','action_plan','kendala_customer','analisa_teknik','order_custom','wa_agent') NOT NULL;
