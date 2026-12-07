-- AL QASR Stock Updation System Schema (TiDB / MySQL-compatible)

CREATE TABLE IF NOT EXISTS schema_migrations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  filename VARCHAR(255) NOT NULL UNIQUE,
  applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS roles (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(50) NOT NULL UNIQUE,
  description TEXT,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
);

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  role_id INT NOT NULL,
  name VARCHAR(120) NOT NULL,
  username VARCHAR(60) NOT NULL UNIQUE,
  email VARCHAR(150) UNIQUE,
  phone VARCHAR(30),
  password_hash VARCHAR(255) NOT NULL,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  last_login_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_users_role FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE RESTRICT,
  INDEX idx_users_role (role_id),
  INDEX idx_users_username (username)
);

CREATE TABLE IF NOT EXISTS products (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(200) NOT NULL UNIQUE,
  unit VARCHAR(40) NOT NULL DEFAULT 'pcs',
  selling_price DECIMAL(12, 2) NOT NULL,
  stock_quantity INT NOT NULL DEFAULT 0,
  min_stock_alert INT NOT NULL DEFAULT 10,
  required_stock INT NOT NULL DEFAULT 25,
  image_url TEXT,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_products_created_by FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_products_name (name),
  INDEX idx_products_active (is_active),
  INDEX idx_products_stock (stock_quantity, min_stock_alert)
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INT AUTO_INCREMENT PRIMARY KEY,
  product_id INT NOT NULL,
  previous_quantity INT NOT NULL,
  quantity_changed INT NOT NULL,
  new_quantity INT NOT NULL,
  movement_type VARCHAR(30) NOT NULL,
  reason VARCHAR(255) NOT NULL DEFAULT '',
  supplier_name VARCHAR(200) NULL,
  notes TEXT,
  user_id INT NOT NULL,
  user_role VARCHAR(30) NOT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_stock_movements_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  CONSTRAINT fk_stock_movements_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  INDEX idx_stock_movements_product (product_id),
  INDEX idx_stock_movements_created (created_at),
  INDEX idx_stock_movements_user (user_id),
  INDEX idx_stock_movements_type (movement_type)
);

CREATE TABLE IF NOT EXISTS daily_counts (
  id INT AUTO_INCREMENT PRIMARY KEY,
  count_date DATE NOT NULL UNIQUE,
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT',
  counted_by INT NOT NULL,
  submitted_at DATETIME(3) NULL,
  reopened_by INT NULL,
  reopened_at DATETIME(3) NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_daily_counts_counted_by FOREIGN KEY (counted_by) REFERENCES users(id) ON DELETE RESTRICT,
  CONSTRAINT fk_daily_counts_reopened_by FOREIGN KEY (reopened_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_daily_counts_date (count_date),
  INDEX idx_daily_counts_user (counted_by)
);

CREATE TABLE IF NOT EXISTS daily_count_items (
  id INT AUTO_INCREMENT PRIMARY KEY,
  count_id INT NOT NULL,
  product_id INT NOT NULL,
  system_quantity INT NOT NULL,
  counted_quantity INT NULL,
  difference INT NOT NULL DEFAULT 0,
  UNIQUE KEY uq_daily_count_product (count_id, product_id),
  CONSTRAINT fk_dci_count FOREIGN KEY (count_id) REFERENCES daily_counts(id) ON DELETE CASCADE,
  CONSTRAINT fk_dci_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT,
  INDEX idx_dci_count (count_id),
  INDEX idx_dci_product (product_id)
);

CREATE TABLE IF NOT EXISTS notifications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  type VARCHAR(40) NOT NULL,
  title VARCHAR(200) NOT NULL,
  message TEXT NOT NULL,
  severity VARCHAR(20) NOT NULL DEFAULT 'INFO',
  product_id INT NULL,
  entity_type VARCHAR(50),
  entity_id VARCHAR(100),
  target_role VARCHAR(20) NOT NULL DEFAULT 'ALL',
  is_resolved TINYINT(1) NOT NULL DEFAULT 0,
  resolved_at DATETIME(3) NULL,
  reminder_date DATE NULL,
  created_by INT NULL,
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_notifications_product FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE,
  CONSTRAINT fk_notifications_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_notifications_created (created_at),
  INDEX idx_notifications_unresolved_product (product_id, type, is_resolved),
  INDEX idx_notifications_reminder_date (type, reminder_date)
);

CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id INT NOT NULL,
  user_id INT NOT NULL,
  read_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (notification_id, user_id),
  CONSTRAINT fk_notif_reads_notif FOREIGN KEY (notification_id) REFERENCES notifications(id) ON DELETE CASCADE,
  CONSTRAINT fk_notif_reads_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS activity_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NULL,
  username VARCHAR(60),
  user_role VARCHAR(30),
  action_type VARCHAR(60) NOT NULL,
  description TEXT NOT NULL,
  entity_type VARCHAR(50),
  entity_id VARCHAR(100),
  metadata JSON NULL,
  ip_address VARCHAR(64),
  created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_activity_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL,
  INDEX idx_activity_logs_user (user_id),
  INDEX idx_activity_logs_created (created_at),
  INDEX idx_activity_logs_action (action_type)
);

CREATE TABLE IF NOT EXISTS shop_settings (
  id INT PRIMARY KEY,
  shop_name VARCHAR(160) NOT NULL DEFAULT 'AL QASR',
  address TEXT,
  phone VARCHAR(40) NOT NULL DEFAULT '+91 98765 43210',
  default_min_stock INT NOT NULL DEFAULT 10,
  currency_symbol VARCHAR(10) NOT NULL DEFAULT '₹',
  units_list JSON NULL,
  daily_count_reminder_time VARCHAR(5) NOT NULL DEFAULT '18:00',
  updated_by INT NULL,
  updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  CONSTRAINT fk_settings_user FOREIGN KEY (updated_by) REFERENCES users(id) ON DELETE SET NULL
);
