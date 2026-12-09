-- Developer update notifications, PDF/image attachments & manuals, and Web Push subscriptions

CREATE TABLE IF NOT EXISTS notification_attachments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  file_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(120) NOT NULL,
  file_size INT NOT NULL,
  file_data MEDIUMBLOB NOT NULL,
  is_manual TINYINT(1) NOT NULL DEFAULT 0,
  title VARCHAR(200) NULL,
  target_role VARCHAR(20) NOT NULL DEFAULT 'ALL',
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX idx_na_manual (is_manual, created_at)
);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS attachment_id INT NULL;

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS is_manual TINYINT(1) NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  user_role VARCHAR(30) NOT NULL,
  endpoint VARCHAR(512) NOT NULL UNIQUE,
  p256dh VARCHAR(255) NOT NULL,
  auth VARCHAR(255) NOT NULL,
  user_agent VARCHAR(255) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_push_sub_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_push_sub_user (user_id),
  INDEX idx_push_sub_role (user_role)
);
