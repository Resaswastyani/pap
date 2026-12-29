-- Simulator Kalkulator Harga Jual: acuan HD, PE, dan PP dipisah (sebelumnya HD & PE memakai satu acuan). PE diawali salinan acuan HD.
ALTER TABLE price_sim_settings MODIFY kode ENUM('hdpe','hd','pe','pp') NOT NULL;
UPDATE IGNORE price_sim_settings SET kode = 'hd' WHERE kode = 'hdpe';
DELETE FROM price_sim_settings WHERE kode = 'hdpe';
INSERT IGNORE INTO price_sim_settings (kode, judul, nama_order, lebar, tebal, kec_blow, per_warna, tinta_persen, gpf_polos, waste_persen, jumlah_order, supplier)
SELECT 'pe', 'Acuan PE (awalnya disalin dari HD)', nama_order, lebar, tebal, kec_blow, per_warna, tinta_persen, gpf_polos, waste_persen, jumlah_order, supplier FROM price_sim_settings WHERE kode = 'hd';
ALTER TABLE price_sim_settings MODIFY kode ENUM('hd','pe','pp') NOT NULL;

-- Info Harga Bahan Baku: semua divisi bisa melihat (tambah / ubah / hapus dibatasi di lib/resin-prices.ts)
INSERT IGNORE INTO division_menus (division_id, menu_key) SELECT id, 'info-harga-bahan' FROM divisions;
