-- Kalender Konten: satu Google Sheet per tahun (mis. jadwal konten 2027 di spreadsheet tersendiri).
-- sheet_id = ID spreadsheet asal baris konten, agar tulis balik (ubah / hapus dari SIMPAP) ke spreadsheet yang benar.
-- NULL = sheet utama (konten lama sebelum ada sheet per tahun).
-- Link per tahun disimpan di app_settings: konten.sheet_url.<tahun> (konten.sheet_url = sheet utama).
ALTER TABLE content_plans ADD COLUMN IF NOT EXISTS sheet_id VARCHAR(100) NULL AFTER sheet_ref;
