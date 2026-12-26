import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Users (RBAC: super_admin | store_owner)
export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    username: text('username'),
    passwordHash: text('password_hash'),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    avatarUrl: text('avatar_url'),
    role: text('role').notNull().default('store_owner'), // 'super_admin' | 'store_owner'
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('users_role_idx').on(t.role),
    index('users_username_idx').on(t.username),
  ],
);

// 2. Stores
export const stores = pgTable(
  'stores',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id').references(() => users.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').default(''),
    logoUrl: text('logo_url'),
    phone: text('phone').default(''),
    address: text('address').default(''),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('stores_owner_idx').on(t.ownerId)],
);

// 3. Categories
export const categories = pgTable(
  'categories',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('categories_store_slug_uq').on(t.storeId, t.slug),
    index('categories_store_idx').on(t.storeId),
  ],
);

// 4. Products (with soft delete)
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    categoryId: integer('category_id').references(() => categories.id, {
      onDelete: 'set null',
    }),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    description: text('description').default(''),
    price: integer('price').notNull(), // Stored in IDR whole units
    stock: integer('stock').notNull().default(0),
    imageUrl: text('image_url'),
    material: text('material').default(''),
    isActive: boolean('is_active').notNull().default(true),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('products_store_sku_uq').on(t.storeId, t.sku),
    uniqueIndex('products_store_slug_uq').on(t.storeId, t.slug),
    index('products_store_idx').on(t.storeId),
    index('products_category_idx').on(t.categoryId),
    index('products_active_idx').on(t.isActive),
  ],
);

// 5. Orders
export const orders = pgTable(
  'orders',
  {
    id: serial('id').primaryKey(),
    storeId: integer('store_id')
      .references(() => stores.id, { onDelete: 'cascade' })
      .notNull(),
    orderNumber: text('order_number').notNull().unique(),
    customerName: text('customer_name').notNull(),
    customerWhatsapp: text('customer_whatsapp').notNull(),
    shippingAddress: text('shipping_address').notNull(),
    notes: text('notes').default(''),
    subtotal: integer('subtotal').notNull(),
    shippingFee: integer('shipping_fee').notNull().default(0),
    totalAmount: integer('total_amount').notNull(),
    paymentStatus: text('payment_status').notNull().default('pending'), // 'pending' | 'paid' | 'expired' | 'failed'
    orderStatus: text('order_status').notNull().default('new'), // 'new' | 'processing' | 'shipped' | 'completed' | 'cancelled'
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('orders_store_idx').on(t.storeId),
    index('orders_payment_status_idx').on(t.paymentStatus),
    index('orders_created_at_idx').on(t.createdAt),
  ],
);

// 6. Order Items
export const orderItems = pgTable(
  'order_items',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    productName: text('product_name').notNull(),
    productSku: text('product_sku').default(''),
    unitPrice: integer('unit_price').notNull(),
    quantity: integer('quantity').notNull(),
    lineTotal: integer('line_total').notNull(),
  },
  (t) => [
    index('order_items_order_idx').on(t.orderId),
    index('order_items_product_idx').on(t.productId),
  ],
);

// 7. Payments (Dynamic QRIS / Midtrans)
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    orderId: integer('order_id')
      .references(() => orders.id, { onDelete: 'cascade' })
      .notNull(),
    transactionRef: text('transaction_ref').notNull().unique(),
    provider: text('provider').notNull().default('midtrans_qris'),
    paymentMethod: text('payment_method').notNull().default('qris'),
    amount: integer('amount').notNull(),
    currency: text('currency').notNull().default('IDR'),
    qrString: text('qr_string').notNull(),
    qrUrl: text('qr_url'),
    status: text('status').notNull().default('pending'), // 'pending' | 'paid' | 'expired' | 'failed'
    midtransTransactionId: text('midtrans_transaction_id'),
    midtransPayload: jsonb('midtrans_payload'),
    paidAt: timestamp('paid_at'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    index('payments_order_idx').on(t.orderId),
    index('payments_status_idx').on(t.status),
  ],
);

// 8. Store Settings
export const storeSettings = pgTable('store_settings', {
  id: serial('id').primaryKey(),
  storeId: integer('store_id')
    .references(() => stores.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  siteName: text('site_name').notNull().default('The Foundry & Co.'),
  tagline: text('tagline').default('Built to Last. Crafted in Small Batches.'),
  currency: text('currency').notNull().default('IDR'),
  qrisMode: text('qris_mode').notNull().default('sandbox'), // 'sandbox' | 'production'
  merchantId: text('merchant_id').default('ID1020304050'),
  shippingFlatRate: integer('shipping_flat_rate').notNull().default(25000),
  freeShippingMin: integer('free_shipping_min').notNull().default(1500000),
  taxRatePercent: numeric('tax_rate_percent', { precision: 5, scale: 2 }).default('0.00'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 9. Activity Logs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    storeId: integer('store_id').references(() => stores.id, { onDelete: 'set null' }),
    actorEmail: text('actor_email').default('system'),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').default(''),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('activity_logs_store_idx').on(t.storeId),
    index('activity_logs_created_at_idx').on(t.createdAt),
  ],
);

// Drizzle Relations
export const usersRelations = relations(users, ({ many }) => ({
  stores: many(stores),
  activityLogs: many(activityLogs),
}));

export const storesRelations = relations(stores, ({ one, many }) => ({
  owner: one(users, {
    fields: [stores.ownerId],
    references: [users.id],
  }),
  categories: many(categories),
  products: many(products),
  orders: many(orders),
  settings: one(storeSettings),
  activityLogs: many(activityLogs),
}));

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  store: one(stores, {
    fields: [categories.storeId],
    references: [stores.id],
  }),
  products: many(products),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  store: one(stores, {
    fields: [products.storeId],
    references: [stores.id],
  }),
  category: one(categories, {
    fields: [products.categoryId],
    references: [categories.id],
  }),
  orderItems: many(orderItems),
}));

export const ordersRelations = relations(orders, ({ one, many }) => ({
  store: one(stores, {
    fields: [orders.storeId],
    references: [stores.id],
  }),
  items: many(orderItems),
  payments: many(payments),
}));

export const orderItemsRelations = relations(orderItems, ({ one }) => ({
  order: one(orders, {
    fields: [orderItems.orderId],
    references: [orders.id],
  }),
  product: one(products, {
    fields: [orderItems.productId],
    references: [products.id],
  }),
}));

export const paymentsRelations = relations(payments, ({ one }) => ({
  order: one(orders, {
    fields: [payments.orderId],
    references: [orders.id],
  }),
}));

export const storeSettingsRelations = relations(storeSettings, ({ one }) => ({
  store: one(stores, {
    fields: [storeSettings.storeId],
    references: [stores.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
  store: one(stores, {
    fields: [activityLogs.storeId],
    references: [stores.id],
  }),
}));
