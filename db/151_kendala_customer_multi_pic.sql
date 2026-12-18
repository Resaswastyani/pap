-- Kendala Customer: PIC penanganan bisa lebih dari satu (pic_id di customer_complaints tetap = PIC pertama)
CREATE TABLE IF NOT EXISTS customer_complaint_pics (
  complaint_id INT UNSIGNED NOT NULL,
  user_id      INT UNSIGNED NOT NULL,
  urutan       SMALLINT     NOT NULL DEFAULT 0,
  PRIMARY KEY (complaint_id, user_id),
  KEY idx_ccp_user (user_id),
  CONSTRAINT fk_ccp_complaint FOREIGN KEY (complaint_id) REFERENCES customer_complaints (id) ON DELETE CASCADE,
  CONSTRAINT fk_ccp_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO customer_complaint_pics (complaint_id, user_id, urutan)
SELECT id, pic_id, 0 FROM customer_complaints WHERE pic_id IS NOT NULL;
