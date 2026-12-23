-- Quotation: kalimat "Harga belum termasuk PPN." pindah ke Syarat & ketentuan agar bisa diedit / dihapus Marketing.
-- ppn_note_auto = 1: penawaran lama tanpa PPN, kalimatnya tetap dicetak otomatis di luar syarat
-- (teks syarat tidak diubah supaya tanda tangan digital yang sudah ada tetap sah). Menjadi 0 saat penawaran diedit.
ALTER TABLE quotations ADD COLUMN IF NOT EXISTS ppn_note_auto TINYINT(1) NOT NULL DEFAULT 0 AFTER syarat;
UPDATE quotations SET ppn_note_auto = 1, updated_at = updated_at WHERE pakai_ppn = 0;

-- Template dokumen: tambahkan kalimatnya di baris pertama syarat default
UPDATE app_settings SET value = CONCAT('Harga belum termasuk PPN.\n', COALESCE(value, ''))
WHERE `key` = 'doc.syarat' AND COALESCE(value, '') NOT LIKE '%belum termasuk ppn%' AND CHAR_LENGTH(COALESCE(value, '')) <= 1970;
