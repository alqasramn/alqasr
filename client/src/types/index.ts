export type UserRole = 'ADMIN' | 'SALESMAN';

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
  tagline: string;
  address: string;
  phone: string;
  email: string;
  gst_number: string;
  currency_symbol: string;
  invoice_prefix: string;
  default_min_stock: number;
  max_salesman_discount_percent: number;
  tax_rate_percent: number;
  receipt_footer: string;
  whatsapp_webhook_url?: string;
}

export interface Category {
  id: number;
  name: string;
  description?: string | null;
  is_active: boolean;
  product_count?: number;
  created_at: string;
}

export interface Product {
  id: number;
  category_id: number;
  category_name: string;
  name: string;
  product_code: string;
  barcode?: string | null;
  brand?: string | null;
  description?: string | null;
  unit: string;
  purchase_price?: number;
  selling_price: number;
  stock_quantity: number;
  min_stock_alert: number;
  image_url?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: number;
  product_id: number;
  product_name: string;
  product_code: string;
  unit?: string;
  previous_quantity: number;
  quantity_changed: number;
  new_quantity: number;
  movement_type: 'INITIAL' | 'STOCK_IN' | 'STOCK_OUT' | 'ADJUSTMENT' | 'SALE' | 'RETURN' | 'PURCHASE';
  reason: string;
  reference_type?: string | null;
  reference_id?: string | null;
  supplier_info?: string | null;
  notes?: string | null;
  user_id: number;
  user_name?: string;
  username?: string;
  user_role: UserRole;
  created_at: string;
}

export interface Sale {
  id: number;
  invoice_number: string;
  salesman_id: number;
  salesman_name: string;
  salesman_username?: string;
  customer_name?: string | null;
  customer_phone?: string | null;
  subtotal: number;
  discount_amount: number;
  discount_percent: number;
  tax_amount: number;
  total_amount: number;
  total_cost?: number;
  payment_method: 'CASH' | 'UPI';
  payment_reference?: string | null;
  status: 'COMPLETED' | 'PARTIALLY_RETURNED' | 'RETURNED';
  notes?: string | null;
  item_count?: number;
  created_at: string;
}

export interface SaleItem {
  id: number;
  sale_id: number;
  product_id: number;
  product_name: string;
  product_code: string;
  unit?: string;
  quantity: number;
  returned_quantity: number;
  unit_price: number;
  unit_cost?: number;
  discount_amount: number;
  line_total: number;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  severity: 'INFO' | 'WARNING' | 'CRITICAL' | 'SUCCESS';
  product_id?: number | null;
  target_role: 'ALL' | 'ADMIN' | 'SALESMAN';
  is_resolved: boolean;
  is_read: boolean;
  created_at: string;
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

export interface SalesmanAccount {
  id: number;
  name: string;
  username: string;
  email?: string | null;
  phone?: string | null;
  is_active: boolean;
  last_login_at?: string | null;
  created_at: string;
  today_sales_amount: number;
  today_transactions: number;
  total_sales_amount: number;
  total_transactions: number;
  stock_updates_count: number;
}
