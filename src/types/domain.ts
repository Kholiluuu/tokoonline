export type UserRole = 'super_admin' | 'store_owner';
export type PaymentStatus = 'pending' | 'paid' | 'expired' | 'failed';
export type OrderStatus = 'new' | 'processing' | 'shipped' | 'completed' | 'cancelled';

export interface AuthUserProfile {
  id: number;
  uid: string;
  username: string | null;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: UserRole;
  isActive: boolean;
  storeId: number | null;
  storeName: string | null;
}

export interface StoreInfo {
  id: number;
  ownerId: number | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  name: string;
  slug: string;
  description: string | null;
  logoUrl: string | null;
  phone: string | null;
  address: string | null;
  isActive: boolean;
  productCount?: number;
  orderCount?: number;
  revenue?: number;
  createdAt: string;
}

export interface Category {
  id: number;
  storeId: number;
  name: string;
  slug: string;
  description: string | null;
  productCount?: number;
  createdAt?: string;
}

export interface Product {
  id: number;
  storeId: number;
  storeName?: string;
  categoryId: number | null;
  categoryName?: string | null;
  categorySlug?: string | null;
  sku: string;
  name: string;
  slug: string;
  description: string | null;
  price: number;
  stock: number;
  imageUrl: string | null;
  material: string | null;
  isActive: boolean;
  createdAt?: string;
}

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface OrderItem {
  id: number;
  orderId: number;
  productId: number | null;
  productName: string;
  productSku: string | null;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
}

export interface PaymentRecord {
  id: number;
  orderId: number;
  orderNumber?: string;
  storeId?: number;
  storeName?: string;
  customerName?: string;
  transactionRef: string;
  provider: string;
  paymentMethod: string;
  amount: number;
  currency: string;
  qrString: string;
  qrUrl: string | null;
  status: PaymentStatus;
  midtransTransactionId: string | null;
  paidAt: string | null;
  expiresAt: string;
  createdAt: string;
}

export interface OrderRecord {
  id: number;
  storeId: number;
  storeName?: string;
  orderNumber: string;
  customerName: string;
  customerWhatsapp: string;
  shippingAddress: string;
  notes: string | null;
  subtotal: number;
  shippingFee: number;
  totalAmount: number;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  createdAt: string;
  updatedAt?: string;
  items?: OrderItem[];
  payment?: PaymentRecord | null;
}

export interface StoreSettings {
  id: number;
  storeId: number;
  siteName: string;
  tagline: string | null;
  currency: string;
  qrisMode: 'sandbox' | 'production';
  merchantId: string | null;
  shippingFlatRate: number;
  freeShippingMin: number;
  taxRatePercent: string | null;
}

export interface ActivityLog {
  id: number;
  userId: number | null;
  storeId: number | null;
  storeName?: string | null;
  actorEmail: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

export interface DashboardSummary {
  totalProducts: number;
  totalOrders: number;
  paidTransactions: number;
  totalRevenue: number;
  totalStores?: number;
  activeStores?: number;
  pendingPayments: number;
  salesSeries: Array<{ label: string; revenue: number; orders: number }>;
  topProducts: Array<{
    productId: number | null;
    productName: string;
    unitsSold: number;
    revenue: number;
  }>;
  recentOrders: OrderRecord[];
}

export interface SalesReportResponse {
  period: 'daily' | 'monthly' | 'yearly';
  from: string;
  to: string;
  totalRevenue: number;
  totalOrders: number;
  paidOrders: number;
  rows: Array<{
    bucket: string;
    ordersCount: number;
    paidCount: number;
    revenue: number;
  }>;
}
