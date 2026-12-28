-- Simulator Kalkulator Harga Jual (menu Marketing), sesuai Excel "Simulator Kalkulator Harga Jual".
-- Acuan (blok kuning di Excel): hanya diubah Super Admin. Harga biji diambil dari Info Harga Bahan Baku milik supplier acuan.
CREATE TABLE IF NOT EXISTS price_sim_settings (
  kode         ENUM('hdpe','pp') NOT NULL,
  judul        VARCHAR(160)  NOT NULL,
  nama_order   VARCHAR(80)   NOT NULL,
  lebar        DECIMAL(8,2)  NOT NULL,
  tebal        DECIMAL(8,4)  NOT NULL,
  kec_blow     DECIMAL(8,2)  NOT NULL,
  per_warna    INT UNSIGNED  NOT NULL,
  gpf_polos    INT UNSIGNED  NOT NULL,
  waste_persen DECIMAL(5,2)  NOT NULL,
  jumlah_order INT UNSIGNED  NOT NULL,
  supplier     VARCHAR(80)   NOT NULL,
  updated_by   INT UNSIGNED  NULL,
  updated_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (kode),
  CONSTRAINT fk_pss_updated FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO price_sim_settings (kode, judul, nama_order, lebar, tebal, kec_blow, per_warna, gpf_polos, waste_persen, jumlah_order, supplier) VALUES
  ('hdpe', 'Acuan Harga Laundry HD Jinjing', 'Briket', 60, 0.03, 40, 2500, 7000, 5, 11000, 'Pancabudi'),
  ('pp', 'Acuan Harga Laundry PP Hanger lebar 60 cm / Jarak Potong 100 cm', 'Briket', 60, 0.03, 36, 2500, 7000, 5, 11000, 'Pancabudi');

-- Direksi yang menyetujui harga dengan indeks profit di bawah 1 (cukup salah satu)
CREATE TABLE IF NOT EXISTS price_sim_approvers (
  user_id INT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id),
  CONSTRAINT fk_psa_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO price_sim_approvers (user_id)
SELECT u.id FROM users u JOIN divisions d ON d.id = u.division_id
WHERE d.code = 'general_manager' AND u.name IN ('Sebastian Wibowo', 'Pak Wibowo');

-- acuan: salinan acuan & harga biji saat disimpan, agar simulasi lama tidak berubah ketika harga bahan diperbarui
CREATE TABLE IF NOT EXISTS price_simulations (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  bahan         ENUM('hd','pe','pp') NOT NULL,
  prospect_id   INT UNSIGNED NULL,
  customer_id   INT UNSIGNED NULL,
  nama_customer VARCHAR(200) NOT NULL,
  lebar         DECIMAL(8,2) NOT NULL,
  tebal         DECIMAL(8,4) NOT NULL,
  include_ppn   TINYINT(1)   NOT NULL DEFAULT 0,
  harga         TEXT         NOT NULL,
  acuan         TEXT         NOT NULL,
  indeks_min    DECIMAL(10,5) NOT NULL,
  catatan       VARCHAR(500) NULL,
  status        ENUM('aman','menunggu','disetujui','ditolak') NOT NULL,
  versi         INT UNSIGNED NOT NULL DEFAULT 1,
  approval_note VARCHAR(500) NULL,
  approved_by   INT UNSIGNED NULL,
  approved_at   DATETIME     NULL,
  created_by    INT UNSIGNED NULL,
  updated_by    INT UNSIGNED NULL,
  created_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_psim_status (status),
  CONSTRAINT fk_psim_prospect FOREIGN KEY (prospect_id) REFERENCES prospects (id) ON DELETE SET NULL,
  CONSTRAINT fk_psim_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE SET NULL,
  CONSTRAINT fk_psim_approved FOREIGN KEY (approved_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_psim_created FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_psim_updated FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Menu: semua divisi Marketing & General Manager (bisa diatur lagi di Manajemen Role)
INSERT IGNORE INTO division_menus (division_id, menu_key)
SELECT id, 'simulator-harga' FROM divisions WHERE code LIKE 'marketing%' OR code = 'general_manager';

-- Role Hanya Lihat: tanpa tambah / ubah / hapus
INSERT IGNORE INTO role_menu_denials (role_id, menu_key, action)
SELECT r.id, 'simulator-harga', x.action FROM roles r
JOIN (SELECT 'create' AS action UNION ALL SELECT 'update' UNION ALL SELECT 'delete') x
WHERE r.code = 'viewer';
