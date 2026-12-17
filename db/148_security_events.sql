-- Peristiwa keamanan (indikasi serangan): CSRF, pola SQL injection / XSS / path traversal, login gagal berulang,
-- akses ditolak berulang. Dicatat untuk Pengaturan > IT dan dikirim sebagai notifikasi ke divisi Staff IT.
CREATE TABLE IF NOT EXISTS security_events (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  jenis       VARCHAR(40)  NOT NULL,
  tingkat     ENUM('rendah','sedang','tinggi') NOT NULL DEFAULT 'sedang',
  ip          VARCHAR(64)  NULL,
  user_id     INT UNSIGNED NULL,
  method      VARCHAR(10)  NULL,
  path        VARCHAR(255) NULL,
  detail      VARCHAR(500) NULL,
  user_agent  VARCHAR(255) NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_security_events_waktu (created_at),
  KEY idx_security_events_jenis_ip (jenis, ip, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE notifications MODIFY type ENUM('meeting_baru','meeting_diubah','meeting_reminder','planning_pic','planning_baru','sistem','prospek_baru','visit_reminder','followup_due','sample_update','desain_update','repeat_order','pembayaran','quotation','perbaikan_mesin','perawatan_mesin','stok_sparepart','pengajuan_pembelian','tiket','action_plan','kendala_customer','analisa_teknik','order_custom','wa_agent','keamanan') NOT NULL;
