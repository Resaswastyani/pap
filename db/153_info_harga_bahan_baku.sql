-- Info Harga Bahan Baku (menu Produksi): harga penawaran biji plastik per supplier (HD / PP / PE, Rp per kg, belum PPN)
-- dicatat per tanggal sehingga riwayat naik / turunnya bisa ditelusuri.
CREATE TABLE IF NOT EXISTS resin_price_updates (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  tanggal     DATE         NOT NULL,
  catatan     VARCHAR(500) NULL,
  created_by  INT UNSIGNED NULL,
  updated_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rpu_tanggal (tanggal),
  CONSTRAINT fk_rpu_created FOREIGN KEY (created_by) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT fk_rpu_updated FOREIGN KEY (updated_by) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- *_awal: selisih yang disebut di info harga pertama supplier (belum ada data sebelumnya untuk dihitung)
CREATE TABLE IF NOT EXISTS resin_price_rows (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  update_id   INT UNSIGNED NOT NULL,
  urutan      SMALLINT     NOT NULL DEFAULT 0,
  supplier    VARCHAR(80)  NOT NULL,
  hd          INT UNSIGNED NULL,
  pp          INT UNSIGNED NULL,
  pe          INT UNSIGNED NULL,
  hd_awal     INT          NULL,
  pp_awal     INT          NULL,
  pe_awal     INT          NULL,
  keterangan  VARCHAR(255) NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_rpr_supplier (update_id, supplier),
  CONSTRAINT fk_rpr_update FOREIGN KEY (update_id) REFERENCES resin_price_updates (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Data pertama: info harga Senin, 28 Desember 2026
INSERT IGNORE INTO resin_price_updates (tanggal) VALUES ('2026-12-28');
INSERT IGNORE INTO resin_price_rows (update_id, urutan, supplier, hd, pp, pe, hd_awal, pp_awal, pe_awal, keterangan)
SELECT u.id, x.urutan, x.supplier, x.hd, x.pp, x.pe, x.hd_awal, x.pp_awal, x.pe_awal, x.keterangan
FROM resin_price_updates u
JOIN (
  SELECT 0 AS urutan, 'BMA' AS supplier, 26000 AS hd, 29450 AS pp, 26100 AS pe, 0 AS hd_awal, 150 AS pp_awal, -200 AS pe_awal, NULL AS keterangan
  UNION ALL SELECT 1, 'SEIA', 25800, 29950, 25950, 0, 0, 0, 'Indent 14 hari'
  UNION ALL SELECT 2, 'Pancabudi', 27000, 31000, 27500, 0, -500, 0, NULL
) x
WHERE u.tanggal = '2026-12-28' AND u.created_by IS NULL;

-- Menu: Produksi, PPIC, Purchasing & General Manager (bisa diatur lagi di Manajemen Role)
INSERT IGNORE INTO division_menus (division_id, menu_key)
SELECT id, 'info-harga-bahan' FROM divisions WHERE code IN ('produksi', 'ppic', 'purchasing', 'general_manager');

-- Role Hanya Lihat: tanpa tambah / ubah / hapus
INSERT IGNORE INTO role_menu_denials (role_id, menu_key, action)
SELECT r.id, 'info-harga-bahan', x.action FROM roles r
JOIN (SELECT 'create' AS action UNION ALL SELECT 'update' UNION ALL SELECT 'delete') x
WHERE r.code = 'viewer';
