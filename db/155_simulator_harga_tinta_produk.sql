-- Simulator Kalkulator Harga Jual, revisi Excel 28 Desember 2026:
-- HPP tinta solvent (persen dari harga per warna), harga per warna 3.500, nama produk, dan jumlah order per simulasi (diisi marketing)
ALTER TABLE price_sim_settings ADD COLUMN IF NOT EXISTS tinta_persen DECIMAL(5,2) NOT NULL DEFAULT 40 AFTER per_warna;
UPDATE price_sim_settings SET per_warna = 3500 WHERE per_warna = 2500;

ALTER TABLE price_simulations
  ADD COLUMN IF NOT EXISTS nama_produk VARCHAR(160) NULL AFTER nama_customer,
  ADD COLUMN IF NOT EXISTS jumlah_order INT UNSIGNED NULL AFTER tebal;
