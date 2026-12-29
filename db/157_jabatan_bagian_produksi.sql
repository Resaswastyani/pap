-- Instruksi Direksi 29 Desember 2026: jabatan "Operator Produksi" berganti nama menjadi "Bagian Produksi".
-- Nama lama yang masih datang dari spreadsheet / form diubah otomatis (lib/hrd.ts namaJabatan).
UPDATE employees SET jabatan = 'Bagian Produksi' WHERE TRIM(jabatan) = 'Operator Produksi';
