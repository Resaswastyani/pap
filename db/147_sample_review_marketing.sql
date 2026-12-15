-- Request Sample: review hasil oleh Marketing sebelum dikirim ke customer.
-- Alur: ... diproduksi -> selesai (produksi) -> lolos_review (Marketing: hasil layak) -> dikirim -> disetujui / revisi
-- Hasil jelek: dari selesai kembali ke dijadwalkan untuk produksi ulang (produksi_ulang = berapa kali diulang).
ALTER TABLE sample_requests
  MODIFY status ENUM('diajukan','dijadwalkan','diproduksi','selesai','lolos_review','dikirim','disetujui','revisi','batal') NOT NULL DEFAULT 'diajukan',
  ADD COLUMN produksi_ulang SMALLINT UNSIGNED NOT NULL DEFAULT 0 AFTER revisi_ke;
