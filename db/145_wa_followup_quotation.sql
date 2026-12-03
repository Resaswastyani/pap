-- AI Agent WhatsApp: follow-up quotation. Quotation berstatus Dikirim yang belum direspons customer dibuatkan draft
-- follow-up oleh AI (hari ke-3 & ke-7 setelah dikirim); tim menyetujui (Kirim / Lewati) sebelum terkirim lewat WhatsApp.

CREATE TABLE IF NOT EXISTS wa_followups (
  id           INT UNSIGNED NOT NULL AUTO_INCREMENT,
  quotation_id INT UNSIGNED NOT NULL,
  ke           TINYINT UNSIGNED NOT NULL,             -- follow-up ke-1 / ke-2
  number_id    INT UNSIGNED NOT NULL,                 -- nomor WhatsApp pengirim
  contact_id   INT UNSIGNED NULL,
  phone        VARCHAR(20)  NOT NULL,
  pesan        TEXT         NOT NULL,                 -- draft dari AI (bisa diedit tim)
  status       ENUM('draft','terkirim','dilewati','batal') NOT NULL DEFAULT 'draft',
  alasan       VARCHAR(255) NULL,                     -- alasan batal otomatis (customer membalas, status berubah, kedaluwarsa)
  sent_at      DATETIME     NULL,
  sent_by      INT UNSIGNED NULL,
  replied_at   DATETIME     NULL,                     -- customer membalas setelah follow-up terkirim
  created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_wa_followup (quotation_id, ke),
  KEY idx_wa_followup_status (status, created_at),
  KEY idx_wa_followup_contact (contact_id, status),
  CONSTRAINT fk_wa_followup_quotation FOREIGN KEY (quotation_id) REFERENCES quotations (id) ON DELETE CASCADE,
  CONSTRAINT fk_wa_followup_contact FOREIGN KEY (contact_id) REFERENCES wa_contacts (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO wa_settings (k, v) VALUES ('followup_aktif', '1'), ('followup_hari', '3,7');
