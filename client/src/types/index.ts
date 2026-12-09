export type UserRole = 'ADMIN' | 'STAFF';

export interface User {
  id: number;
  username: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  role: UserRole;
  is_active?: boolean;
  last_login_at?: string | null;
  created_at?: string;
}

export interface ShopSettings {
  shop_name: string;
  address: string;
  phone: string;
  default_min_stock: number;
  currency_symbol: string;
  units_list: string[];
  daily_count_reminder_time: string;
}

export interface Product {
  id: number;
  name: string;
  unit: string;
  selling_price: number;
  stock_quantity: number;
  min_stock_alert: number;
  required_stock: number;
  image_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: number;
  product_id: number;
  product_name: string;
  unit?: string;
  previous_quantity: number;
  quantity_changed: number;
  new_quantity: number;
  movement_type: 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT';
  reason: string;
  supplier_name?: string | null;
  notes?: string | null;
  user_id: number;
  user_name?: string;
  username?: string;
  user_role: UserRole;
  created_at: string;
}

export interface DailyCountSummary {
  id: number;
  count_date: string;
  status: 'DRAFT' | 'SUBMITTED';
  counted_by: number;
  counted_by_name: string;
  counted_by_username?: string;
  submitted_at?: string | null;
  reopened_at?: string | null;
  products_counted?: number;
  differences_count?: number;
}

export interface DailyCountItem {
  product_id: number;
  product_name: string;
  unit: string;
  system_quantity: number;
  counted_quantity: number | null;
  difference: number;
}

export interface NeededItem {
  id: number;
  name: string;
  unit: string;
  selling_price: number;
  stock_quantity: number;
  min_stock_alert: number;
  required_stock: number;
  quantity_to_buy: number;
  estimated_cost: number;
  urgency: 'OUT_OF_STOCK' | 'LOW_STOCK';
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  product_id?: number | null;
  target_role: 'ALL' | 'ADMIN' | 'STAFF';
  is_resolved: boolean;
  is_read: boolean;
  attachment_id?: number | null;
  is_manual?: boolean;
  attachment_name?: string | null;
  attachment_mime?: string | null;
  attachment_size?: number | null;
  created_at: string;
}

export interface UserManualItem {
  notification_id: number;
  title: string;
  message: string;
  target_role: 'ALL' | 'ADMIN' | 'STAFF';
  created_at: string;
  attachment_id: number;
  file_name: string;
  mime_type: string;
  file_size: number;
}

export interface ActivityLog {
  id: number;
  user_id?: number | null;
  username?: string | null;
  user_role?: string | null;
  action_type: string;
  description: string;
  entity_type?: string | null;
  entity_id?: string | null;
  created_at: string;
}

export interface StaffAccount {
  id: number;
  name: string;
  username: string;
  email?: string | null;
  phone?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  created_at: string;
  stock_updates_count: number;
  today_updates_count: number;
  daily_counts_done: number;
}
