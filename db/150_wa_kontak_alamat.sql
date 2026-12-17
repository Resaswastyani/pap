-- AI Agent WhatsApp: alamat kontak (ditanyakan AI di awal chat bersama nama)
ALTER TABLE wa_contacts ADD COLUMN IF NOT EXISTS alamat VARCHAR(500) NULL AFTER nama;
