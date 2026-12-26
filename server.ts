import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import multer from 'multer';
import { z } from 'zod';
import { and, desc, eq, gte, ilike, isNull, lte, or, sql } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  activityLogs,
  categories,
  orderItems,
  orders,
  payments,
  products,
  storeSettings,
  stores,
  users,
} from './src/db/schema.ts';
import {
  constantTimeEqual,
  createSessionToken,
  getEnvAdminConfig,
  hashPassword,
  loadAppUserById,
  requireAuth,
  requireSuperAdmin,
  resolveScopedStoreId,
  verifyPassword,
  type AuthRequest,
} from './src/middleware/auth.ts';
import {
  computeMidtransSignature,
  generateDynamicQris,
  getMidtransServerKey,
  getSigningSecret,
  processVerifiedPaymentWebhook,
  verifyMidtransSignature,
} from './src/server/qris.ts';
import { ensureSeedData } from './src/server/seed.ts';

dotenv.config();

const app = express();
const PORT = Number(process.env['PORT'] ?? 3000);
const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));

// Basic security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple sliding window rate limiter for checkout & webhook routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// Serve uploaded product images safely
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1d' }));

// Multer storage for product photo uploads
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.jpg';
    cb(null, `product-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      cb(new Error('Only JPG, PNG, and WebP images are permitted.'));
      return;
    }
    cb(null, true);
  },
});

// Lazy one-time seed runner (never runs eager probes at module load!)
let seedPromise: Promise<void> | null = null;
async function ensureSeedOnce(): Promise<void> {
  if (!seedPromise) {
    seedPromise = ensureSeedData().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  await seedPromise;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function handleError(res: Response, error: unknown, fallbackMessage: string) {
  console.error(fallbackMessage, error);
  const pgCode =
    (error as { code?: string; cause?: { code?: string } })?.code ??
    (error as { cause?: { code?: string } })?.cause?.code;
  if (pgCode === '23505') {
    res.status(409).json({ error: 'A record with that unique value already exists.' });
    return;
  }
  if (pgCode === '23503') {
    res.status(400).json({ error: 'Referenced record does not exist.' });
    return;
  }
  const msg = error instanceof Error ? error.message : fallbackMessage;
  res.status(500).json({ error: msg.includes('Database') ? msg : fallbackMessage });
}

async function logActivity(params: {
  userId?: number | null;
  storeId?: number | null;
  actorEmail?: string;
  action: string;
  entityType: string;
  entityId?: string;
  metadata?: Record<string, unknown>;
}) {
  try {
    await db.insert(activityLogs).values({
      userId: params.userId && params.userId > 0 ? params.userId : null,
      storeId: params.storeId ?? null,
      actorEmail: params.actorEmail ?? 'system',
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId ?? '',
      metadata: params.metadata ?? null,
    });
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

// =========================================================================
// PUBLIC STOREFRONT API (No login required)
// =========================================================================

app.get('/api/storefront/catalog', async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const search = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
    const categorySlug = typeof req.query['category'] === 'string' ? req.query['category'].trim() : '';
    const storeSlug = typeof req.query['store'] === 'string' ? req.query['store'].trim() : '';

    const activeStores = await db
      .select({
        id: stores.id,
        name: stores.name,
        slug: stores.slug,
        description: stores.description,
        address: stores.address,
        phone: stores.phone,
        isActive: stores.isActive,
      })
      .from(stores)
      .where(eq(stores.isActive, true))
      .orderBy(stores.id);

    const activeStoreIds = activeStores.map((s) => s.id);
    const selectedStore = storeSlug
      ? activeStores.find((s) => s.slug === storeSlug) ?? null
      : null;

    const allCats = await db
      .select({
        id: categories.id,
        storeId: categories.storeId,
        name: categories.name,
        slug: categories.slug,
        description: categories.description,
      })
      .from(categories)
      .orderBy(categories.name);

    const conditions = [eq(products.isActive, true), isNull(products.deletedAt)];
    if (selectedStore) {
      conditions.push(eq(products.storeId, selectedStore.id));
    }
    if (search) {
      const pattern = `%${search}%`;
      conditions.push(
        or(
          ilike(products.name, pattern),
          ilike(products.description, pattern),
          ilike(products.sku, pattern),
          ilike(products.material, pattern),
        )!,
      );
    }

    const rawProducts = await db
      .select({
        id: products.id,
        storeId: products.storeId,
        storeName: stores.name,
        storeIsActive: stores.isActive,
        categoryId: products.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        sku: products.sku,
        name: products.name,
        slug: products.slug,
        description: products.description,
        price: products.price,
        stock: products.stock,
        imageUrl: products.imageUrl,
        material: products.material,
        isActive: products.isActive,
        createdAt: products.createdAt,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(...conditions, eq(stores.isActive, true)))
      .orderBy(desc(products.createdAt));

    const filteredProducts = categorySlug && categorySlug !== 'all'
      ? rawProducts.filter((p) => p.categorySlug === categorySlug)
      : rawProducts;

    const flagshipSettingsRows = activeStores[0]
      ? await db
          .select()
          .from(storeSettings)
          .where(eq(storeSettings.storeId, activeStores[0].id))
          .limit(1)
      : [];

    res.json({
      stores: activeStores,
      categories: allCats.filter((c) => activeStoreIds.includes(c.storeId)),
      products: filteredProducts,
      settings: flagshipSettingsRows[0] ?? {
        siteName: 'The Foundry & Co.',
        tagline: 'Built to Last. Crafted in Small Batches.',
        currency: 'IDR',
        qrisMode: getMidtransServerKey() ? 'production' : 'sandbox',
        shippingFlatRate: 25000,
        freeShippingMin: 1500000,
      },
      sandboxMode: !getMidtransServerKey(),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load catalog.');
  }
});

app.get('/api/storefront/products/:id', async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Invalid product ID.' });
      return;
    }

    const rows = await db
      .select({
        id: products.id,
        storeId: products.storeId,
        storeName: stores.name,
        categoryId: products.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        sku: products.sku,
        name: products.name,
        slug: products.slug,
        description: products.description,
        price: products.price,
        stock: products.stock,
        imageUrl: products.imageUrl,
        material: products.material,
        isActive: products.isActive,
        createdAt: products.createdAt,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(eq(products.id, id), isNull(products.deletedAt), eq(stores.isActive, true)))
      .limit(1);

    if (!rows[0]) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }
    res.json({ product: rows[0] });
  } catch (error) {
    handleError(res, error, 'Failed to load product.');
  }
});

const checkoutSchema = z.object({
  customerName: z.string().trim().min(2, 'Full name is required.').max(120),
  customerWhatsapp: z
    .string()
    .trim()
    .min(8, 'Enter a valid WhatsApp number.')
    .max(24)
    .regex(/^[0-9+\-\s()]+$/, 'WhatsApp number contains invalid characters.'),
  shippingAddress: z.string().trim().min(8, 'Complete shipping address is required.').max(500),
  notes: z.string().trim().max(300).optional(),
  items: z
    .array(
      z.object({
        productId: z.number().int().positive(),
        quantity: z.number().int().min(1).max(99),
      }),
    )
    .min(1, 'Cart cannot be empty.'),
});

app.post('/api/storefront/checkout', rateLimit(20, 60_000), async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const parsed = checkoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid checkout details.' });
      return;
    }

    const { customerName, customerWhatsapp, shippingAddress, notes, items } = parsed.data;

    // Group items inside a single atomic DB transaction using authoritative DB prices & stock checks
    const createdResult = await db.transaction(async (tx) => {
      const resolvedItems: Array<{
        productId: number;
        storeId: number;
        productName: string;
        productSku: string;
        unitPrice: number;
        quantity: number;
        lineTotal: number;
      }> = [];

      for (const reqItem of items) {
        const rows = await tx
          .select()
          .from(products)
          .where(and(eq(products.id, reqItem.productId), isNull(products.deletedAt), eq(products.isActive, true)))
          .limit(1);
        const prod = rows[0];
        if (!prod) {
          throw new Error(`Product #${reqItem.productId} is no longer available.`);
        }
        if (prod.stock < reqItem.quantity) {
          throw new Error(`Insufficient stock for ${prod.name} (${prod.stock} left).`);
        }

        // Decrement stock safely
        await tx
          .update(products)
          .set({ stock: prod.stock - reqItem.quantity, updatedAt: new Date() })
          .where(eq(products.id, prod.id));

        resolvedItems.push({
          productId: prod.id,
          storeId: prod.storeId,
          productName: prod.name,
          productSku: prod.sku,
          unitPrice: prod.price,
          quantity: reqItem.quantity,
          lineTotal: prod.price * reqItem.quantity,
        });
      }

      const primaryStoreId = resolvedItems[0].storeId;
      const storeRow = await tx.select().from(stores).where(eq(stores.id, primaryStoreId)).limit(1);
      const settingsRow = await tx
        .select()
        .from(storeSettings)
        .where(eq(storeSettings.storeId, primaryStoreId))
        .limit(1);

      const flatRate = settingsRow[0]?.shippingFlatRate ?? 25000;
      const freeMin = settingsRow[0]?.freeShippingMin ?? 1500000;
      const subtotal = resolvedItems.reduce((sum, it) => sum + it.lineTotal, 0);
      const shippingFee = subtotal >= freeMin ? 0 : flatRate;
      const totalAmount = subtotal + shippingFee;

      const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
      const orderNumber = `ORD-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}${suffix}`;
      const transactionRef = `TRX-${orderNumber}`;

      const [orderRow] = await tx
        .insert(orders)
        .values({
          storeId: primaryStoreId,
          orderNumber,
          customerName,
          customerWhatsapp,
          shippingAddress,
          notes: notes ?? '',
          subtotal,
          shippingFee,
          totalAmount,
          paymentStatus: 'pending',
          orderStatus: 'new',
        })
        .returning();

      await tx.insert(orderItems).values(
        resolvedItems.map((it) => ({
          orderId: orderRow.id,
          productId: it.productId,
          productName: it.productName,
          productSku: it.productSku,
          unitPrice: it.unitPrice,
          quantity: it.quantity,
          lineTotal: it.lineTotal,
        })),
      );

      const qr = await generateDynamicQris({
        transactionRef,
        amount: totalAmount,
        merchantId: settingsRow[0]?.merchantId ?? 'ID1020260001',
        merchantName: storeRow[0]?.name ?? 'The Foundry & Co.',
      });

      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      const [paymentRow] = await tx
        .insert(payments)
        .values({
          orderId: orderRow.id,
          transactionRef,
          provider: qr.provider,
          paymentMethod: 'qris',
          amount: totalAmount,
          currency: 'IDR',
          qrString: qr.qrString,
          qrUrl: qr.qrUrl,
          status: 'pending',
          midtransTransactionId: qr.midtransTransactionId,
          midtransPayload: qr.midtransPayload,
          expiresAt,
        })
        .returning();

      await tx.insert(activityLogs).values({
        storeId: primaryStoreId,
        actorEmail: 'guest-checkout',
        action: 'order.created',
        entityType: 'order',
        entityId: orderNumber,
        metadata: { customerName, totalAmount, itemCount: resolvedItems.length },
      });

      return { order: orderRow, items: resolvedItems, payment: paymentRow };
    });

    res.status(201).json({
      ...createdResult,
      sandboxMode: !getMidtransServerKey(),
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Checkout failed.';
    if (msg.includes('Insufficient stock') || msg.includes('no longer available')) {
      res.status(409).json({ error: msg });
      return;
    }
    handleError(res, error, 'Unable to complete checkout.');
  }
});

app.get('/api/storefront/orders/:orderNumber', async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const orderNumber = String(req.params['orderNumber'] ?? '').trim();
    const orderRows = await db
      .select({
        id: orders.id,
        storeId: orders.storeId,
        storeName: stores.name,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        customerWhatsapp: orders.customerWhatsapp,
        shippingAddress: orders.shippingAddress,
        notes: orders.notes,
        subtotal: orders.subtotal,
        shippingFee: orders.shippingFee,
        totalAmount: orders.totalAmount,
        paymentStatus: orders.paymentStatus,
        orderStatus: orders.orderStatus,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .where(eq(orders.orderNumber, orderNumber))
      .limit(1);

    if (!orderRows[0]) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const items = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.orderId, orderRows[0].id));

    const payRows = await db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        transactionRef: payments.transactionRef,
        provider: payments.provider,
        paymentMethod: payments.paymentMethod,
        amount: payments.amount,
        currency: payments.currency,
        qrString: payments.qrString,
        qrUrl: payments.qrUrl,
        status: payments.status,
        midtransTransactionId: payments.midtransTransactionId,
        paidAt: payments.paidAt,
        expiresAt: payments.expiresAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .where(eq(payments.orderId, orderRows[0].id))
      .orderBy(desc(payments.id))
      .limit(1);

    res.json({
      order: {
        ...orderRows[0],
        items,
        payment: payRows[0] ?? null,
      },
      sandboxMode: !getMidtransServerKey(),
    });
  } catch (error) {
    handleError(res, error, 'Failed to retrieve order.');
  }
});

// =========================================================================
// MIDTRANS QRIS WEBHOOK (SHA-512 Signature Verification + Idempotency)
// =========================================================================

app.post('/api/payments/midtrans-webhook', rateLimit(60, 60_000), async (req: Request, res: Response) => {
  try {
    const payload = req.body as Record<string, unknown>;
    const orderId = String(payload['order_id'] ?? '');
    const statusCode = String(payload['status_code'] ?? '');
    const grossAmount = String(payload['gross_amount'] ?? '');
    const signatureKey = String(payload['signature_key'] ?? '');
    const transactionStatus = String(payload['transaction_status'] ?? '');
    const fraudStatus = payload['fraud_status'] ? String(payload['fraud_status']) : undefined;
    const transactionId = payload['transaction_id'] ? String(payload['transaction_id']) : undefined;

    if (!orderId || !statusCode || !grossAmount || !signatureKey || !transactionStatus) {
      res.status(400).json({ error: 'Missing required webhook fields.' });
      return;
    }

    const valid = verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount,
      signatureKey,
    });
    if (!valid) {
      res.status(403).json({ error: 'Invalid webhook signature.' });
      return;
    }

    const result = await processVerifiedPaymentWebhook({
      orderId,
      transactionStatus,
      fraudStatus,
      statusCode,
      grossAmount,
      transactionId,
      rawPayload: payload,
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Webhook processing failed.';
    if (message.includes('not found')) {
      res.status(404).json({ error: message });
      return;
    }
    if (message.includes('mismatch')) {
      res.status(400).json({ error: message });
      return;
    }
    handleError(res, error, 'Webhook processing failed.');
  }
});

// Sandbox simulator: builds a SHA-512 signed webhook notification and runs the exact server verifier
app.post('/api/payments/sandbox-confirm', rateLimit(20, 60_000), async (req: Request, res: Response) => {
  if (getMidtransServerKey()) {
    res.status(403).json({ error: 'Sandbox simulation is disabled when live Midtrans credentials are active.' });
    return;
  }
  try {
    const transactionRef = String(req.body?.transactionRef ?? '').trim();
    const outcome = req.body?.outcome === 'expire' ? 'expire' : 'settlement';
    if (!transactionRef) {
      res.status(400).json({ error: 'transactionRef is required.' });
      return;
    }

    const rows = await db
      .select()
      .from(payments)
      .where(eq(payments.transactionRef, transactionRef))
      .limit(1);
    const paymentRow = rows[0];
    if (!paymentRow) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    const statusCode = outcome === 'settlement' ? '200' : '407';
    const grossAmount = `${paymentRow.amount}.00`;
    const signatureKey = computeMidtransSignature({
      orderId: transactionRef,
      statusCode,
      grossAmount,
      serverKey: getSigningSecret(),
    });

    const signedPayload = {
      order_id: transactionRef,
      status_code: statusCode,
      gross_amount: grossAmount,
      transaction_status: outcome,
      fraud_status: 'accept',
      payment_type: 'qris',
      transaction_id: paymentRow.midtransTransactionId ?? `SBX-${Date.now()}`,
      signature_key: signatureKey,
      simulated_sandbox: true,
    };

    if (!verifyMidtransSignature({ orderId: transactionRef, statusCode, grossAmount, signatureKey })) {
      res.status(500).json({ error: 'Signature verification failed.' });
      return;
    }

    const result = await processVerifiedPaymentWebhook({
      orderId: transactionRef,
      transactionStatus: outcome,
      fraudStatus: 'accept',
      statusCode,
      grossAmount,
      transactionId: signedPayload.transaction_id,
      rawPayload: signedPayload,
    });

    res.json({ ok: true, ...result });
  } catch (error) {
    handleError(res, error, 'Failed to simulate QRIS payment.');
  }
});

// =========================================================================
// USERNAME & PASSWORD AUTHENTICATION API
// =========================================================================

async function hasClaimedAdminAccount(): Promise<boolean> {
  const rows = await db
    .select({ id: users.id, passwordHash: users.passwordHash, role: users.role })
    .from(users)
    .where(eq(users.role, 'super_admin'));
  return rows.some((r) => Boolean(r.passwordHash));
}

app.get('/api/auth/status', async (_req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const envAdmin = getEnvAdminConfig();
    if (envAdmin) {
      res.json({ setupRequired: false, envAdminConfigured: true });
      return;
    }
    const claimed = await hasClaimedAdminAccount();
    res.json({ setupRequired: !claimed, envAdminConfigured: false });
  } catch (error) {
    handleError(res, error, 'Failed to check auth status.');
  }
});

const setupSchema = z.object({
  name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter.').max(100),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, 'Username minimal 3 karakter.')
    .max(40)
    .regex(/^[a-z0-9._-]+$/, 'Username hanya boleh huruf, angka, titik, garis bawah, atau strip.'),
  password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
  email: z.string().trim().email().optional().or(z.literal('')),
});

app.post('/api/auth/setup', rateLimit(10, 60_000), async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    if (getEnvAdminConfig()) {
      res.status(403).json({ error: 'Akun admin sudah diatur melalui environment variable.' });
      return;
    }
    const parsed = setupSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data admin tidak valid.' });
      return;
    }

    const { name, username, password } = parsed.data;
    const email = (parsed.data.email || `${username}@foundrymercantile.local`).toLowerCase();
    const passwordHash = hashPassword(password);

    const createdUser = await db.transaction(async (tx) => {
      const existingAdmins = await tx
        .select({ id: users.id, passwordHash: users.passwordHash })
        .from(users)
        .where(eq(users.role, 'super_admin'));
      if (existingAdmins.some((a) => Boolean(a.passwordHash))) {
        throw new Error('SETUP_ALREADY_CLAIMED');
      }

      const conflict = await tx
        .select({ id: users.id })
        .from(users)
        .where(or(eq(users.username, username), eq(users.email, email)))
        .limit(1);

      let userRow;
      if (conflict[0]) {
        const [updated] = await tx
          .update(users)
          .set({
            name,
            username,
            email,
            passwordHash,
            role: 'super_admin',
            isActive: true,
            updatedAt: new Date(),
          })
          .where(eq(users.id, conflict[0].id))
          .returning();
        userRow = updated;
      } else {
        const [inserted] = await tx
          .insert(users)
          .values({
            uid: `local-${crypto.randomBytes(6).toString('hex')}`,
            username,
            passwordHash,
            name,
            email,
            role: 'super_admin',
            isActive: true,
          })
          .returning();
        userRow = inserted;
      }

      const flagship = await tx
        .select({ id: stores.id })
        .from(stores)
        .where(eq(stores.slug, 'the-foundry-co'))
        .limit(1);
      if (flagship[0]) {
        await tx
          .update(stores)
          .set({ ownerId: userRow.id, updatedAt: new Date() })
          .where(eq(stores.id, flagship[0].id));
      }

      await tx.insert(activityLogs).values({
        userId: userRow.id,
        storeId: flagship[0]?.id ?? null,
        actorEmail: userRow.email,
        action: 'admin.setup_completed',
        entityType: 'user',
        entityId: String(userRow.id),
        metadata: { username: userRow.username },
      });

      return userRow;
    });

    const profile = await loadAppUserById(createdUser.id);
    const token = createSessionToken({ userId: createdUser.id, role: 'super_admin' });
    res.status(201).json({
      token,
      user: { ...profile, storeName: 'The Foundry & Co.' },
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'SETUP_ALREADY_CLAIMED') {
      res.status(403).json({ error: 'Akun admin pertama sudah dibuat. Silakan login.' });
      return;
    }
    handleError(res, error, 'Gagal membuat akun admin.');
  }
});

const loginSchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.').max(120),
  password: z.string().min(1, 'Password wajib diisi.').max(128),
});

app.post('/api/auth/login', rateLimit(15, 60_000), async (req: Request, res: Response) => {
  try {
    await ensureSeedOnce();
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Input login tidak valid.' });
      return;
    }

    const identifier = parsed.data.username.toLowerCase();
    const password = parsed.data.password;

    // 1. Env-configured Admin credentials override DB fallback
    const envAdmin = getEnvAdminConfig();
    if (
      envAdmin &&
      constantTimeEqual(identifier, envAdmin.username) &&
      constantTimeEqual(password, envAdmin.password)
    ) {
      const firstStore = await db
        .select({ id: stores.id, name: stores.name })
        .from(stores)
        .orderBy(stores.id)
        .limit(1);
      const token = createSessionToken({ userId: 0, role: 'super_admin', isEnvAdmin: true });
      res.json({
        token,
        user: {
          id: 0,
          uid: 'env-super-admin',
          username: envAdmin.username,
          name: 'Administrator',
          email: `${envAdmin.username}@local`,
          avatarUrl: null,
          role: 'super_admin',
          isActive: true,
          storeId: firstStore[0]?.id ?? null,
          storeName: firstStore[0]?.name ?? null,
        },
      });
      return;
    }

    // 2. Lookup by username or email in PostgreSQL
    const rows = await db
      .select()
      .from(users)
      .where(or(eq(users.username, identifier), eq(users.email, identifier)))
      .limit(1);

    const userRow = rows[0];
    if (!userRow || !userRow.passwordHash || !verifyPassword(password, userRow.passwordHash)) {
      res.status(401).json({ error: 'Username atau password salah.' });
      return;
    }
    if (!userRow.isActive) {
      res.status(403).json({ error: 'Akun ini telah dinonaktifkan oleh admin.' });
      return;
    }

    const profile = await loadAppUserById(userRow.id);
    let storeName: string | null = null;
    if (profile?.storeId) {
      const sRows = await db
        .select({ name: stores.name })
        .from(stores)
        .where(eq(stores.id, profile.storeId))
        .limit(1);
      storeName = sRows[0]?.name ?? null;
    }

    const token = createSessionToken({
      userId: userRow.id,
      role: userRow.role === 'super_admin' ? 'super_admin' : 'store_owner',
    });

    await logActivity({
      userId: userRow.id,
      storeId: profile?.storeId ?? null,
      actorEmail: userRow.username || userRow.email,
      action: 'user.login',
      entityType: 'user',
      entityId: String(userRow.id),
    });

    res.json({
      token,
      user: { ...profile, storeName },
    });
  } catch (error) {
    handleError(res, error, 'Gagal melakukan login.');
  }
});

app.post('/api/auth/logout', requireAuth, async (req: AuthRequest, res: Response) => {
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    if (req.user?.isEnvAdmin) {
      res.status(400).json({
        error: 'Password admin dikelola lewat ADMIN_PASSWORD di pengaturan Secrets/environment.',
      });
      return;
    }
    const schema = z.object({
      currentPassword: z.string().min(1, 'Password lama wajib diisi.'),
      newPassword: z.string().min(6, 'Password baru minimal 6 karakter.').max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Input tidak valid.' });
      return;
    }

    const rows = await db
      .select()
      .from(users)
      .where(eq(users.id, req.user!.id))
      .limit(1);
    const userRow = rows[0];
    if (!userRow || !userRow.passwordHash || !verifyPassword(parsed.data.currentPassword, userRow.passwordHash)) {
      res.status(401).json({ error: 'Password lama tidak sesuai.' });
      return;
    }

    await db
      .update(users)
      .set({ passwordHash: hashPassword(parsed.data.newPassword), updatedAt: new Date() })
      .where(eq(users.id, userRow.id));

    await logActivity({
      userId: userRow.id,
      actorEmail: userRow.username || userRow.email,
      action: 'user.password_changed',
      entityType: 'user',
      entityId: String(userRow.id),
    });

    res.json({ ok: true });
  } catch (error) {
    handleError(res, error, 'Gagal mengganti password.');
  }
});

app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    let storeName: string | null = null;
    if (req.user?.storeId) {
      const sRows = await db
        .select({ name: stores.name })
        .from(stores)
        .where(eq(stores.id, req.user.storeId))
        .limit(1);
      storeName = sRows[0]?.name ?? null;
    }
    res.json({
      user: {
        ...req.user,
        storeName,
      },
    });
  } catch (error) {
    handleError(res, error, 'Failed to load profile.');
  }
});

// =========================================================================
// STORE OWNER DASHBOARD API (Scoped by store_id)
// =========================================================================

async function ensureStoreAccess(req: AuthRequest, res: Response): Promise<number | null> {
  const requested = req.query['storeId'] ? Number(req.query['storeId']) : null;
  let storeId = resolveScopedStoreId(req.user!, requested);

  if (!storeId && req.user?.role === 'super_admin') {
    const first = await db.select({ id: stores.id }).from(stores).orderBy(stores.id).limit(1);
    storeId = first[0]?.id ?? null;
  }

  if (!storeId) {
    res.status(403).json({ error: 'No store is currently assigned to your account.' });
    return null;
  }
  return storeId;
}

app.post('/api/store/upload', requireAuth, upload.single('image'), (req: AuthRequest, res: Response) => {
  if (!req.file) {
    res.status(400).json({ error: 'Please select a JPG, PNG, or WebP image file.' });
    return;
  }
  res.status(201).json({ url: `/uploads/${req.file.filename}` });
});

app.get('/api/store/summary', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const prodRows = await db
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.storeId, storeId), isNull(products.deletedAt)));

    const storeOrders = await db
      .select()
      .from(orders)
      .where(eq(orders.storeId, storeId))
      .orderBy(desc(orders.createdAt));

    const paidOrders = storeOrders.filter((o) => o.paymentStatus === 'paid');
    const pendingPayments = storeOrders.filter((o) => o.paymentStatus === 'pending').length;
    const totalRevenue = paidOrders.reduce((acc, o) => acc + o.totalAmount, 0);

    // Build 14-day sales chart series
    const salesMap = new Map<string, { revenue: number; orders: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      salesMap.set(key, { revenue: 0, orders: 0 });
    }
    for (const ord of storeOrders) {
      const key = new Date(ord.createdAt).toISOString().slice(0, 10);
      const slot = salesMap.get(key);
      if (slot) {
        slot.orders += 1;
        if (ord.paymentStatus === 'paid') {
          slot.revenue += ord.totalAmount;
        }
      }
    }
    const salesSeries = Array.from(salesMap.entries()).map(([iso, vals]) => ({
      label: iso.slice(5), // MM-DD
      revenue: vals.revenue,
      orders: vals.orders,
    }));

    // Top products from paid orders
    const allItems = await db
      .select({
        productId: orderItems.productId,
        productName: orderItems.productName,
        quantity: orderItems.quantity,
        lineTotal: orderItems.lineTotal,
        paymentStatus: orders.paymentStatus,
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(eq(orders.storeId, storeId));

    const productAgg = new Map<string, { productId: number | null; productName: string; unitsSold: number; revenue: number }>();
    for (const item of allItems) {
      if (item.paymentStatus !== 'paid') continue;
      const existing = productAgg.get(item.productName) ?? {
        productId: item.productId,
        productName: item.productName,
        unitsSold: 0,
        revenue: 0,
      };
      existing.unitsSold += item.quantity;
      existing.revenue += item.lineTotal;
      productAgg.set(item.productName, existing);
    }

    const topProducts = Array.from(productAgg.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 5);

    res.json({
      storeId,
      totalProducts: prodRows.length,
      totalOrders: storeOrders.length,
      paidTransactions: paidOrders.length,
      totalRevenue,
      pendingPayments,
      salesSeries,
      topProducts,
      recentOrders: storeOrders.slice(0, 6),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load store summary.');
  }
});

// Categories CRUD
app.get('/api/store/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const rows = await db
      .select({
        id: categories.id,
        storeId: categories.storeId,
        name: categories.name,
        slug: categories.slug,
        description: categories.description,
        createdAt: categories.createdAt,
        productCount: sql<number>`count(${products.id}) filter (where ${products.deletedAt} is null)::int`,
      })
      .from(categories)
      .leftJoin(products, eq(products.categoryId, categories.id))
      .where(eq(categories.storeId, storeId))
      .groupBy(categories.id)
      .orderBy(categories.name);

    res.json({ categories: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load categories.');
  }
});

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(300).optional(),
});

app.post('/api/store/categories', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid category.' });
      return;
    }

    const [created] = await db
      .insert(categories)
      .values({
        storeId,
        name: parsed.data.name,
        slug: slugify(parsed.data.name),
        description: parsed.data.description ?? '',
      })
      .returning();

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'category.created',
      entityType: 'category',
      entityId: String(created.id),
      metadata: { name: created.name },
    });

    res.status(201).json({ category: created });
  } catch (error) {
    handleError(res, error, 'Failed to create category.');
  }
});

app.put('/api/store/categories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const id = Number(req.params['id']);
    const parsed = categorySchema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid category input.' });
      return;
    }

    const [updated] = await db
      .update(categories)
      .set({
        name: parsed.data.name,
        slug: slugify(parsed.data.name),
        description: parsed.data.description ?? '',
        updatedAt: new Date(),
      })
      .where(and(eq(categories.id, id), eq(categories.storeId, storeId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Category not found in this store.' });
      return;
    }
    res.json({ category: updated });
  } catch (error) {
    handleError(res, error, 'Failed to update category.');
  }
});

app.delete('/api/store/categories/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const id = Number(req.params['id']);
    const [deleted] = await db
      .delete(categories)
      .where(and(eq(categories.id, id), eq(categories.storeId, storeId)))
      .returning();
    if (!deleted) {
      res.status(404).json({ error: 'Category not found.' });
      return;
    }
    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'category.deleted',
      entityType: 'category',
      entityId: String(id),
      metadata: { name: deleted.name },
    });
    res.json({ ok: true });
  } catch (error) {
    handleError(res, error, 'Failed to delete category.');
  }
});

// Products CRUD
app.get('/api/store/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const rows = await db
      .select({
        id: products.id,
        storeId: products.storeId,
        categoryId: products.categoryId,
        categoryName: categories.name,
        categorySlug: categories.slug,
        sku: products.sku,
        name: products.name,
        slug: products.slug,
        description: products.description,
        price: products.price,
        stock: products.stock,
        imageUrl: products.imageUrl,
        material: products.material,
        isActive: products.isActive,
        createdAt: products.createdAt,
      })
      .from(products)
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(and(eq(products.storeId, storeId), isNull(products.deletedAt)))
      .orderBy(desc(products.createdAt));

    res.json({ products: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load products.');
  }
});

const productSchema = z.object({
  name: z.string().trim().min(2).max(140),
  sku: z.string().trim().min(2).max(50),
  categoryId: z.number().int().positive().nullable().optional(),
  description: z.string().trim().max(1500).optional(),
  price: z.number().int().min(1000).max(500_000_000),
  stock: z.number().int().min(0).max(100_000),
  material: z.string().trim().max(120).optional(),
  imageUrl: z.string().trim().max(500).nullable().optional(),
  isActive: z.boolean().optional(),
});

app.post('/api/store/products', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid product details.' });
      return;
    }

    const d = parsed.data;
    const [created] = await db
      .insert(products)
      .values({
        storeId,
        categoryId: d.categoryId ?? null,
        sku: d.sku.toUpperCase(),
        name: d.name,
        slug: `${slugify(d.name)}-${crypto.randomBytes(2).toString('hex')}`,
        description: d.description ?? '',
        price: d.price,
        stock: d.stock,
        material: d.material ?? '',
        imageUrl: d.imageUrl ?? null,
        isActive: d.isActive ?? true,
      })
      .returning();

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'product.created',
      entityType: 'product',
      entityId: created.sku,
      metadata: { name: created.name, price: created.price },
    });

    res.status(201).json({ product: created });
  } catch (error) {
    handleError(res, error, 'Failed to create product.');
  }
});

app.put('/api/store/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const id = Number(req.params['id']);
    const parsed = productSchema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id)) {
      res.status(400).json({ error: parsed.error?.issues[0]?.message ?? 'Invalid product update.' });
      return;
    }

    const d = parsed.data;
    const [updated] = await db
      .update(products)
      .set({
        categoryId: d.categoryId ?? null,
        sku: d.sku.toUpperCase(),
        name: d.name,
        description: d.description ?? '',
        price: d.price,
        stock: d.stock,
        material: d.material ?? '',
        imageUrl: d.imageUrl ?? null,
        isActive: d.isActive ?? true,
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, id), eq(products.storeId, storeId), isNull(products.deletedAt)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Product not found in this store.' });
      return;
    }

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'product.updated',
      entityType: 'product',
      entityId: updated.sku,
      metadata: { name: updated.name, stock: updated.stock, isActive: updated.isActive },
    });

    res.json({ product: updated });
  } catch (error) {
    handleError(res, error, 'Failed to update product.');
  }
});

app.delete('/api/store/products/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const id = Number(req.params['id']);
    const [deleted] = await db
      .update(products)
      .set({ deletedAt: new Date(), isActive: false, updatedAt: new Date() })
      .where(and(eq(products.id, id), eq(products.storeId, storeId), isNull(products.deletedAt)))
      .returning();

    if (!deleted) {
      res.status(404).json({ error: 'Product not found.' });
      return;
    }

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'product.deleted',
      entityType: 'product',
      entityId: deleted.sku,
      metadata: { name: deleted.name },
    });
    res.json({ ok: true });
  } catch (error) {
    handleError(res, error, 'Failed to delete product.');
  }
});

// Store Orders & Status Updates
app.get('/api/store/orders', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const orderRows = await db
      .select()
      .from(orders)
      .where(eq(orders.storeId, storeId))
      .orderBy(desc(orders.createdAt));

    const results = await Promise.all(
      orderRows.map(async (ord) => {
        const items = await db.select().from(orderItems).where(eq(orderItems.orderId, ord.id));
        const payRows = await db
          .select()
          .from(payments)
          .where(eq(payments.orderId, ord.id))
          .orderBy(desc(payments.id))
          .limit(1);
        return { ...ord, items, payment: payRows[0] ?? null };
      }),
    );

    res.json({ orders: results });
  } catch (error) {
    handleError(res, error, 'Failed to load orders.');
  }
});

app.patch('/api/store/orders/:id/status', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;
    const id = Number(req.params['id']);
    const schema = z.object({
      orderStatus: z.enum(['new', 'processing', 'shipped', 'completed', 'cancelled']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid order status.' });
      return;
    }

    const [updated] = await db
      .update(orders)
      .set({ orderStatus: parsed.data.orderStatus, updatedAt: new Date() })
      .where(and(eq(orders.id, id), eq(orders.storeId, storeId)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'order.status_updated',
      entityType: 'order',
      entityId: updated.orderNumber,
      metadata: { orderStatus: updated.orderStatus },
    });

    res.json({ order: updated });
  } catch (error) {
    handleError(res, error, 'Failed to update order status.');
  }
});

// Store Transactions
app.get('/api/store/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const rows = await db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        transactionRef: payments.transactionRef,
        provider: payments.provider,
        paymentMethod: payments.paymentMethod,
        amount: payments.amount,
        currency: payments.currency,
        qrString: payments.qrString,
        qrUrl: payments.qrUrl,
        status: payments.status,
        midtransTransactionId: payments.midtransTransactionId,
        paidAt: payments.paidAt,
        expiresAt: payments.expiresAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .where(eq(orders.storeId, storeId))
      .orderBy(desc(payments.createdAt));

    res.json({ transactions: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load transactions.');
  }
});

// Store Sales Reports (Daily / Monthly / Yearly)
app.get('/api/store/reports', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const periodRaw = String(req.query['period'] ?? 'daily');
    const period: 'daily' | 'monthly' | 'yearly' =
      periodRaw === 'monthly' || periodRaw === 'yearly' ? periodRaw : 'daily';

    const fromStr = typeof req.query['from'] === 'string' && req.query['from']
      ? req.query['from']
      : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const toStr = typeof req.query['to'] === 'string' && req.query['to']
      ? req.query['to']
      : new Date().toISOString().slice(0, 10);

    const fromDate = new Date(`${fromStr}T00:00:00.000Z`);
    const toDate = new Date(`${toStr}T23:59:59.999Z`);

    const orderRows = await db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.storeId, storeId),
          gte(orders.createdAt, fromDate),
          lte(orders.createdAt, toDate),
        ),
      )
      .orderBy(desc(orders.createdAt));

    const buckets = new Map<string, { ordersCount: number; paidCount: number; revenue: number }>();
    for (const o of orderRows) {
      const iso = new Date(o.createdAt).toISOString();
      const bucketKey =
        period === 'yearly'
          ? iso.slice(0, 4)
          : period === 'monthly'
            ? iso.slice(0, 7)
            : iso.slice(0, 10);
      const curr = buckets.get(bucketKey) ?? { ordersCount: 0, paidCount: 0, revenue: 0 };
      curr.ordersCount += 1;
      if (o.paymentStatus === 'paid') {
        curr.paidCount += 1;
        curr.revenue += o.totalAmount;
      }
      buckets.set(bucketKey, curr);
    }

    const rows = Array.from(buckets.entries())
      .map(([bucket, stats]) => ({ bucket, ...stats }))
      .sort((a, b) => b.bucket.localeCompare(a.bucket));

    const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
    const totalOrders = rows.reduce((s, r) => s + r.ordersCount, 0);
    const paidOrders = rows.reduce((s, r) => s + r.paidCount, 0);

    res.json({ period, from: fromStr, to: toStr, totalRevenue, totalOrders, paidOrders, rows });
  } catch (error) {
    handleError(res, error, 'Failed to generate sales report.');
  }
});

// Store Settings
app.get('/api/store/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const rows = await db
      .select()
      .from(storeSettings)
      .where(eq(storeSettings.storeId, storeId))
      .limit(1);

    res.json({ settings: rows[0] ?? null });
  } catch (error) {
    handleError(res, error, 'Failed to load settings.');
  }
});

app.put('/api/store/settings', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const storeId = await ensureStoreAccess(req, res);
    if (!storeId) return;

    const schema = z.object({
      siteName: z.string().trim().min(2).max(120),
      tagline: z.string().trim().max(200).optional(),
      qrisMode: z.enum(['sandbox', 'production']),
      merchantId: z.string().trim().max(60).optional(),
      shippingFlatRate: z.number().int().min(0).max(500000),
      freeShippingMin: z.number().int().min(0).max(50000000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid settings.' });
      return;
    }

    const [updated] = await db
      .insert(storeSettings)
      .values({
        storeId,
        siteName: parsed.data.siteName,
        tagline: parsed.data.tagline ?? '',
        qrisMode: parsed.data.qrisMode,
        merchantId: parsed.data.merchantId ?? '',
        shippingFlatRate: parsed.data.shippingFlatRate,
        freeShippingMin: parsed.data.freeShippingMin,
      })
      .onConflictDoUpdate({
        target: storeSettings.storeId,
        set: {
          siteName: parsed.data.siteName,
          tagline: parsed.data.tagline ?? '',
          qrisMode: parsed.data.qrisMode,
          merchantId: parsed.data.merchantId ?? '',
          shippingFlatRate: parsed.data.shippingFlatRate,
          freeShippingMin: parsed.data.freeShippingMin,
          updatedAt: new Date(),
        },
      })
      .returning();

    await logActivity({
      userId: req.user?.id,
      storeId,
      actorEmail: req.user?.email,
      action: 'settings.updated',
      entityType: 'store_settings',
      entityId: String(storeId),
      metadata: { qrisMode: updated.qrisMode, siteName: updated.siteName },
    });

    res.json({ settings: updated });
  } catch (error) {
    handleError(res, error, 'Failed to save settings.');
  }
});

// =========================================================================
// SUPER ADMIN DASHBOARD API
// =========================================================================

app.get('/api/admin/summary', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const allStores = await db.select().from(stores);
    const allProducts = await db.select().from(products).where(isNull(products.deletedAt));
    const allOrders = await db
      .select({
        id: orders.id,
        storeId: orders.storeId,
        storeName: stores.name,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        customerWhatsapp: orders.customerWhatsapp,
        shippingAddress: orders.shippingAddress,
        notes: orders.notes,
        subtotal: orders.subtotal,
        shippingFee: orders.shippingFee,
        totalAmount: orders.totalAmount,
        paymentStatus: orders.paymentStatus,
        orderStatus: orders.orderStatus,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .orderBy(desc(orders.createdAt));

    const paidOrders = allOrders.filter((o) => o.paymentStatus === 'paid');
    const totalRevenue = paidOrders.reduce((s, o) => s + o.totalAmount, 0);

    const salesMap = new Map<string, { revenue: number; orders: number }>();
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      salesMap.set(d.toISOString().slice(0, 10), { revenue: 0, orders: 0 });
    }
    for (const o of allOrders) {
      const k = new Date(o.createdAt).toISOString().slice(0, 10);
      const slot = salesMap.get(k);
      if (slot) {
        slot.orders += 1;
        if (o.paymentStatus === 'paid') slot.revenue += o.totalAmount;
      }
    }

    res.json({
      totalStores: allStores.length,
      activeStores: allStores.filter((s) => s.isActive).length,
      totalProducts: allProducts.length,
      totalOrders: allOrders.length,
      paidTransactions: paidOrders.length,
      pendingPayments: allOrders.filter((o) => o.paymentStatus === 'pending').length,
      totalRevenue,
      salesSeries: Array.from(salesMap.entries()).map(([iso, v]) => ({
        label: iso.slice(5),
        revenue: v.revenue,
        orders: v.orders,
      })),
      topProducts: [],
      recentOrders: allOrders.slice(0, 8),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load platform summary.');
  }
});

app.get('/api/admin/stores', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    await ensureSeedOnce();
    const rows = await db
      .select({
        id: stores.id,
        ownerId: stores.ownerId,
        ownerName: users.name,
        ownerEmail: users.email,
        name: stores.name,
        slug: stores.slug,
        description: stores.description,
        phone: stores.phone,
        address: stores.address,
        isActive: stores.isActive,
        createdAt: stores.createdAt,
      })
      .from(stores)
      .leftJoin(users, eq(stores.ownerId, users.id))
      .orderBy(stores.id);

    const enriched = await Promise.all(
      rows.map(async (st) => {
        const prodRows = await db
          .select({ id: products.id })
          .from(products)
          .where(and(eq(products.storeId, st.id), isNull(products.deletedAt)));
        const ordRows = await db.select().from(orders).where(eq(orders.storeId, st.id));
        const revenue = ordRows
          .filter((o) => o.paymentStatus === 'paid')
          .reduce((acc, o) => acc + o.totalAmount, 0);
        return {
          ...st,
          productCount: prodRows.length,
          orderCount: ordRows.length,
          revenue,
        };
      }),
    );

    res.json({ stores: enriched });
  } catch (error) {
    handleError(res, error, 'Failed to load stores.');
  }
});

app.post('/api/admin/stores', requireAuth, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(120),
      description: z.string().trim().max(400).optional(),
      phone: z.string().trim().max(30).optional(),
      address: z.string().trim().max(300).optional(),
      ownerEmail: z.string().trim().email().optional().or(z.literal('')),
      ownerName: z.string().trim().max(100).optional(),
      ownerUsername: z.string().trim().toLowerCase().max(40).optional().or(z.literal('')),
      ownerPassword: z.string().min(6).max(128).optional().or(z.literal('')),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid store data.' });
      return;
    }

    let ownerId: number | null = null;
    if (parsed.data.ownerEmail || parsed.data.ownerUsername) {
      const username = parsed.data.ownerUsername || null;
      const email = (
        parsed.data.ownerEmail || `${username ?? 'owner'}@store.local`
      ).toLowerCase();
      const existing = await db
        .select()
        .from(users)
        .where(
          username
            ? or(eq(users.email, email), eq(users.username, username))
            : eq(users.email, email),
        )
        .limit(1);
      if (existing[0]) {
        ownerId = existing[0].id;
      } else {
        const [newOwner] = await db
          .insert(users)
          .values({
            uid: `local-${crypto.randomBytes(6).toString('hex')}`,
            username,
            passwordHash: parsed.data.ownerPassword ? hashPassword(parsed.data.ownerPassword) : null,
            name: parsed.data.ownerName || username || email.split('@')[0],
            email,
            role: 'store_owner',
            isActive: true,
          })
          .returning();
        ownerId = newOwner.id;
      }
    }

    const [created] = await db
      .insert(stores)
      .values({
        ownerId,
        name: parsed.data.name,
        slug: `${slugify(parsed.data.name)}-${crypto.randomBytes(2).toString('hex')}`,
        description: parsed.data.description ?? '',
        phone: parsed.data.phone ?? '',
        address: parsed.data.address ?? '',
        isActive: true,
      })
      .returning();

    await db.insert(storeSettings).values({
      storeId: created.id,
      siteName: created.name,
      qrisMode: 'sandbox',
      shippingFlatRate: 25000,
      freeShippingMin: 1500000,
    });

    await logActivity({
      userId: req.user?.id,
      storeId: created.id,
      actorEmail: req.user?.email,
      action: 'store.created',
      entityType: 'store',
      entityId: String(created.id),
      metadata: { name: created.name },
    });

    res.status(201).json({ store: created });
  } catch (error) {
    handleError(res, error, 'Failed to create store.');
  }
});

app.patch('/api/admin/stores/:id/toggle', requireAuth, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    const rows = await db.select().from(stores).where(eq(stores.id, id)).limit(1);
    if (!rows[0]) {
      res.status(404).json({ error: 'Store not found.' });
      return;
    }
    const [updated] = await db
      .update(stores)
      .set({ isActive: !rows[0].isActive, updatedAt: new Date() })
      .where(eq(stores.id, id))
      .returning();

    await logActivity({
      userId: req.user?.id,
      storeId: id,
      actorEmail: req.user?.email,
      action: updated.isActive ? 'store.activated' : 'store.deactivated',
      entityType: 'store',
      entityId: String(id),
      metadata: { name: updated.name },
    });

    res.json({ store: updated });
  } catch (error) {
    handleError(res, error, 'Failed to toggle store status.');
  }
});

app.get('/api/admin/users', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: users.id,
        uid: users.uid,
        username: users.username,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        passwordHash: users.passwordHash,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt));
    res.json({
      users: rows.map(({ passwordHash, ...rest }) => ({
        ...rest,
        hasPassword: Boolean(passwordHash),
      })),
    });
  } catch (error) {
    handleError(res, error, 'Failed to load users.');
  }
});

app.post('/api/admin/users', requireAuth, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const schema = z.object({
      name: z.string().trim().min(2).max(100),
      username: z
        .string()
        .trim()
        .toLowerCase()
        .min(3)
        .max(40)
        .regex(/^[a-z0-9._-]+$/, 'Username hanya boleh huruf, angka, titik, garis bawah, atau strip.'),
      email: z.string().trim().email().optional().or(z.literal('')),
      password: z.string().min(6, 'Password minimal 6 karakter.').max(128),
      role: z.enum(['super_admin', 'store_owner']),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Data user tidak valid.' });
      return;
    }

    const email = (parsed.data.email || `${parsed.data.username}@foundrymercantile.local`).toLowerCase();
    const conflict = await db
      .select({ id: users.id })
      .from(users)
      .where(or(eq(users.username, parsed.data.username), eq(users.email, email)))
      .limit(1);
    if (conflict[0]) {
      res.status(409).json({ error: 'Username atau email sudah terdaftar.' });
      return;
    }

    const [created] = await db
      .insert(users)
      .values({
        uid: `local-${crypto.randomBytes(6).toString('hex')}`,
        username: parsed.data.username,
        passwordHash: hashPassword(parsed.data.password),
        name: parsed.data.name,
        email,
        role: parsed.data.role,
        isActive: true,
      })
      .returning({
        id: users.id,
        uid: users.uid,
        username: users.username,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });

    await logActivity({
      userId: req.user?.id,
      actorEmail: req.user?.username || req.user?.email,
      action: 'user.created',
      entityType: 'user',
      entityId: String(created.id),
      metadata: { username: created.username, role: created.role },
    });

    res.status(201).json({ user: { ...created, hasPassword: true } });
  } catch (error) {
    handleError(res, error, 'Gagal membuat akun user.');
  }
});

app.patch('/api/admin/users/:id', requireAuth, requireSuperAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const id = Number(req.params['id']);
    const schema = z.object({
      role: z.enum(['super_admin', 'store_owner']).optional(),
      isActive: z.boolean().optional(),
      username: z
        .string()
        .trim()
        .toLowerCase()
        .min(3)
        .max(40)
        .regex(/^[a-z0-9._-]+$/)
        .optional(),
      password: z.string().min(6).max(128).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || !Number.isInteger(id)) {
      res.status(400).json({ error: parsed.error?.issues[0]?.message ?? 'Invalid user update.' });
      return;
    }

    if (parsed.data.username) {
      const taken = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.username, parsed.data.username))
        .limit(1);
      if (taken[0] && taken[0].id !== id) {
        res.status(409).json({ error: 'Username sudah dipakai user lain.' });
        return;
      }
    }

    const [updated] = await db
      .update(users)
      .set({
        ...(parsed.data.role ? { role: parsed.data.role } : {}),
        ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        ...(parsed.data.username ? { username: parsed.data.username } : {}),
        ...(parsed.data.password ? { passwordHash: hashPassword(parsed.data.password) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning({
        id: users.id,
        uid: users.uid,
        username: users.username,
        name: users.name,
        email: users.email,
        role: users.role,
        isActive: users.isActive,
        createdAt: users.createdAt,
      });
    if (!updated) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    await logActivity({
      userId: req.user?.id,
      actorEmail: req.user?.username || req.user?.email,
      action: parsed.data.password ? 'user.password_reset' : 'user.updated',
      entityType: 'user',
      entityId: String(id),
      metadata: { role: updated.role, isActive: updated.isActive },
    });
    res.json({ user: updated });
  } catch (error) {
    handleError(res, error, 'Failed to update user.');
  }
});

app.get('/api/admin/products', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: products.id,
        storeId: products.storeId,
        storeName: stores.name,
        categoryId: products.categoryId,
        categoryName: categories.name,
        sku: products.sku,
        name: products.name,
        slug: products.slug,
        price: products.price,
        stock: products.stock,
        imageUrl: products.imageUrl,
        isActive: products.isActive,
        createdAt: products.createdAt,
      })
      .from(products)
      .innerJoin(stores, eq(products.storeId, stores.id))
      .leftJoin(categories, eq(products.categoryId, categories.id))
      .where(isNull(products.deletedAt))
      .orderBy(desc(products.createdAt));

    res.json({ products: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load all products.');
  }
});

app.get('/api/admin/orders', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: orders.id,
        storeId: orders.storeId,
        storeName: stores.name,
        orderNumber: orders.orderNumber,
        customerName: orders.customerName,
        customerWhatsapp: orders.customerWhatsapp,
        shippingAddress: orders.shippingAddress,
        subtotal: orders.subtotal,
        shippingFee: orders.shippingFee,
        totalAmount: orders.totalAmount,
        paymentStatus: orders.paymentStatus,
        orderStatus: orders.orderStatus,
        createdAt: orders.createdAt,
      })
      .from(orders)
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .orderBy(desc(orders.createdAt));
    res.json({ orders: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load all orders.');
  }
});

app.get('/api/admin/payments', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: payments.id,
        orderId: payments.orderId,
        orderNumber: orders.orderNumber,
        storeId: orders.storeId,
        storeName: stores.name,
        customerName: orders.customerName,
        transactionRef: payments.transactionRef,
        provider: payments.provider,
        paymentMethod: payments.paymentMethod,
        amount: payments.amount,
        currency: payments.currency,
        qrString: payments.qrString,
        qrUrl: payments.qrUrl,
        status: payments.status,
        midtransTransactionId: payments.midtransTransactionId,
        paidAt: payments.paidAt,
        expiresAt: payments.expiresAt,
        createdAt: payments.createdAt,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.orderId, orders.id))
      .innerJoin(stores, eq(orders.storeId, stores.id))
      .orderBy(desc(payments.createdAt));

    res.json({ payments: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load payments.');
  }
});

app.get('/api/admin/activity-logs', requireAuth, requireSuperAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const rows = await db
      .select({
        id: activityLogs.id,
        userId: activityLogs.userId,
        storeId: activityLogs.storeId,
        storeName: stores.name,
        actorEmail: activityLogs.actorEmail,
        action: activityLogs.action,
        entityType: activityLogs.entityType,
        entityId: activityLogs.entityId,
        metadata: activityLogs.metadata,
        createdAt: activityLogs.createdAt,
      })
      .from(activityLogs)
      .leftJoin(stores, eq(activityLogs.storeId, stores.id))
      .orderBy(desc(activityLogs.createdAt))
      .limit(100);

    res.json({ logs: rows });
  } catch (error) {
    handleError(res, error, 'Failed to load activity logs.');
  }
});

// Serve frontend via Vite middleware in dev, or dist/ in production
async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    const srcAssetsPath = path.resolve(process.cwd(), 'src/assets');
    if (fs.existsSync(srcAssetsPath)) {
      app.use('/src/assets', express.static(srcAssetsPath));
    }
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`The Foundry & Co. server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server boot failure:', err);
  process.exit(1);
});
