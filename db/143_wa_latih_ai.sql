-- AI Agent WhatsApp: "Latih AI" — contoh balasan asli tim PAP (pesan customer -> balasan yang benar).
-- AI mengambil contoh yang paling mirip dengan pesan masuk untuk meniru gaya bahasa tim (few-shot).
-- Sumber: koreksi balasan AI di inbox, balasan tim yang dijadikan contoh, impor export chat WhatsApp (.txt), atau ditulis manual.

CREATE TABLE IF NOT EXISTS wa_examples (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  pertanyaan  TEXT         NOT NULL,                  -- pesan customer
  balasan     TEXT         NOT NULL,                  -- balasan tim yang benar / natural
  sumber      ENUM('koreksi','tim','impor','manual') NOT NULL DEFAULT 'manual',
  catatan     VARCHAR(255) NULL,                      -- mis. nama file impor / nama customer
  aktif       TINYINT(1)   NOT NULL DEFAULT 1,
  created_by  INT UNSIGNED NULL,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_wa_examples_aktif (aktif, sumber)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
