export type Role = 'owner' | 'kasir';

export interface User {
  id: number;
  username: string;
  name: string;
  role: Role;
  pin?: string;
  active?: number | boolean;
  created_at?: string;
}

export interface SettingsMap {
  restaurant_name: string;
  restaurant_tagline: string;
  address: string;
  phone: string;
  receipt_footer: string;
  tax_percent: string;
  service_percent: string;
  qris_merchant_name: string;
  qris_nmid: string;
  system_open: string;
  [key: string]: string;
}

export interface Shift {
  id: number;
  user_id: number;
  user_name: string;
  opened_at: string;
  closed_at: string | null;
  opening_cash: number;
  expected_cash: number;
  actual_cash: number | null;
  cash_sales: number;
  qris_sales: number;
  expenses_cash: number;
  status: 'open' | 'closed';
  notes: string;
}

export interface Category {
  id: number;
  name: string;
  icon: string;
  sort_order: number;
  active: boolean;
}

export interface ModifierOption {
  id: number;
  group_id: number;
  name: string;
  price_delta: number;
  sort_order: number;
  is_available: boolean;
}

export interface ModifierGroup {
  id: number;
  name: string;
  selection_type: 'single' | 'multiple';
  required: boolean;
  min_select: number;
  max_select: number;
  sort_order: number;
  options: ModifierOption[];
}

export interface Product {
  id: number;
  category_id: number;
  category_name: string;
  sku: string;
  name: string;
  description: string;
  price: number;
  cost_price: number;
  stock: number;
  track_stock: boolean;
  image_emoji: string;
  is_available: boolean;
  modifier_groups: ModifierGroup[];
  modifier_group_ids: number[];
}

export interface SelectedModifier {
  group: string;
  name: string;
  price_delta: number;
}

export type DiscountType = 'none' | 'percent' | 'fixed';

export interface CartItem {
  temp_id: string;
  product_id: number | null;
  product_name: string;
  category_name: string;
  unit_price: number;
  modifiers: SelectedModifier[];
  quantity: number;
  discount_type: DiscountType;
  discount_value: number;
  notes: string;
}

export interface OrderItem {
  id: number;
  order_id: number;
  product_id: number | null;
  product_name: string;
  category_name: string;
  unit_price: number;
  modifiers: SelectedModifier[];
  modifiers_total: number;
  quantity: number;
  discount_type: DiscountType;
  discount_value: number;
  discount_amount: number;
  line_subtotal: number;
  line_total: number;
  notes: string;
}

export interface Order {
  id: number;
  invoice_number: string;
  order_type: 'dine_in' | 'takeaway';
  table_id: number | null;
  table_label: string;
  customer_name: string;
  guest_count: number;
  user_id: number;
  cashier_name: string;
  shift_id: number | null;
  status: 'open' | 'paid' | 'void' | 'merged';
  subtotal: number;
  item_discount_total: number;
  order_discount_type: DiscountType;
  order_discount_value: number;
  order_discount_amount: number;
  tax_percent: number;
  tax_amount: number;
  service_percent: number;
  service_amount: number;
  grand_total: number;
  payment_method: 'tunai' | 'qris' | null;
  cash_received: number;
  cash_change: number;
  qris_ref: string;
  notes: string;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
  items: OrderItem[];
}

export interface RestaurantTable {
  id: number;
  table_number: string;
  label: string;
  area: string;
  capacity: number;
  status: 'available' | 'occupied' | 'merged';
  current_order_id: number | null;
  merged_into_table_id: number | null;
  current_order: Order | null;
  merged_children: Array<{ id: number; table_number: string; label: string; capacity: number }>;
}

export interface Supplier {
  id: number;
  name: string;
  contact_person: string;
  phone: string;
  address: string;
  category: string;
  notes: string;
  active: boolean;
}

export interface PurchaseItem {
  id?: number;
  product_id: number | null;
  item_name: string;
  qty: number;
  unit: string;
  unit_cost: number;
  total_cost: number;
}

export interface Purchase {
  id: number;
  purchase_number: string;
  supplier_id: number | null;
  supplier_name: string;
  purchase_date: string;
  supplier_invoice_no: string;
  total_amount: number;
  payment_status: 'lunas' | 'tempo';
  notes: string;
  created_by_name: string;
  created_at: string;
  items: PurchaseItem[];
}

export interface Expense {
  id: number;
  expense_date: string;
  category: string;
  title: string;
  amount: number;
  payment_source: 'kas_kasir' | 'transfer_owner';
  notes: string;
  created_by_name: string;
  created_at: string;
}
