-- Analisa Teknik / Rekomendasi Proses Produksi: isian PPIC campuran bahan baku & aturan packing.
-- Diisi PPIC (juga untuk analisa yang diajukan Marketing), tercetak di PDF & Word.
ALTER TABLE prospect_tech_analyses ADD COLUMN IF NOT EXISTS campuran_bahan TEXT NULL AFTER jumlah_gambar;
ALTER TABLE prospect_tech_analyses ADD COLUMN IF NOT EXISTS aturan_packing TEXT NULL AFTER campuran_bahan;
