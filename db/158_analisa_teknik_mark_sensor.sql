-- Analisa Teknik (Marketing & PPIC): pilihan sensor print sesuai formulir Dept Tehnik.
-- Gambar yg bisa disensor; bila tidak ada, ditambah MARK SENSOR; serta Continues Print.
ALTER TABLE prospect_tech_analyses ADD COLUMN IF NOT EXISTS sensor_gambar TINYINT(1) NOT NULL DEFAULT 0 AFTER kesulitan_print;
ALTER TABLE prospect_tech_analyses ADD COLUMN IF NOT EXISTS mark_sensor TINYINT(1) NOT NULL DEFAULT 0 AFTER sensor_gambar;
ALTER TABLE prospect_tech_analyses ADD COLUMN IF NOT EXISTS continues_print TINYINT(1) NOT NULL DEFAULT 0 AFTER mark_sensor;
