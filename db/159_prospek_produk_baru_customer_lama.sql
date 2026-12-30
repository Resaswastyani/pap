-- Prospek: dua pilihan jenis. 'baru' = prospek customer baru (dan produknya), 'lama' = produk / item baru dari customer lama.
-- Prospek 'lama' selalu punya customer_id dan tidak ikut dipindahkan otomatis ke Handover saat customer-nya order.
ALTER TABLE prospects ADD COLUMN IF NOT EXISTS jenis_prospek ENUM('baru','lama') NOT NULL DEFAULT 'baru' AFTER id;
