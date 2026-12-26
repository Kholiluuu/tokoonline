import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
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
} from '../db/schema.ts';
import { generateDynamicQris } from './qris.ts';

export async function ensureSeedData(): Promise<void> {
  const existingStores = await db.select({ id: stores.id }).from(stores).limit(1);
  if (existingStores.length > 0) {
    return;
  }

  console.log('Seeding initial American Heritage e-commerce catalog into PostgreSQL...');

  // Seed default placeholder owners (replaced or reassigned when real Google users sign in)
  const [seedAdmin] = await db
    .insert(users)
    .values({
      uid: 'seed-super-admin',
      name: 'Arthur Callahan',
      email: 'admin@foundrymercantile.com',
      role: 'super_admin',
      isActive: true,
    })
    .onConflictDoNothing()
    .returning();

  const [seedPartner] = await db
    .insert(users)
    .values({
      uid: 'seed-store-owner-2',
      name: 'Clara Henderson',
      email: 'clara@redrockgoods.com',
      role: 'store_owner',
      isActive: true,
    })
    .onConflictDoNothing()
    .returning();

  // Store 1: The Foundry & Co. (flagship)
  const [flagship] = await db
    .insert(stores)
    .values({
      ownerId: seedAdmin?.id ?? null,
      name: 'The Foundry & Co.',
      slug: 'the-foundry-co',
      description:
        'Heritage American workwear, Goodyear-welted boots, waxed canvas travel gear, and vegetable-tanned saddle leather goods crafted in small batches.',
      phone: '+62 812-3456-7890',
      address: 'Jl. Kemang Raya No. 48, Jakarta Selatan',
      isActive: true,
    })
    .returning();

  // Store 2: Red Rock Goods (secondary store for multi-tenant admin view)
  const [partnerStore] = await db
    .insert(stores)
    .values({
      ownerId: seedPartner?.id ?? null,
      name: 'Red Rock Leatherworks',
      slug: 'red-rock-leatherworks',
      description:
        'Small-batch western belts, hand-stitched goods, and solid brass hardware forged for decades of daily use.',
      phone: '+62 811-9876-5432',
      address: 'Jl. Braga No. 112, Bandung',
      isActive: true,
    })
    .returning();

  await db.insert(storeSettings).values([
    {
      storeId: flagship.id,
      siteName: 'The Foundry & Co.',
      tagline: 'Built to Last. Crafted in Small Batches.',
      currency: 'IDR',
      qrisMode: 'sandbox',
      merchantId: 'ID1020260001',
      shippingFlatRate: 25000,
      freeShippingMin: 1500000,
      taxRatePercent: '0.00',
    },
    {
      storeId: partnerStore.id,
      siteName: 'Red Rock Leatherworks',
      tagline: 'Honest Leather. Solid Brass.',
      currency: 'IDR',
      qrisMode: 'sandbox',
      merchantId: 'ID1020260002',
      shippingFlatRate: 20000,
      freeShippingMin: 1000000,
      taxRatePercent: '0.00',
    },
  ]);

  // Categories for The Foundry & Co.
  const catRows = await db
    .insert(categories)
    .values([
      {
        storeId: flagship.id,
        name: 'Outerwear & Shirts',
        slug: 'outerwear-shirts',
        description: 'Selvedge denim jackets and heavyweight buffalo-check wool flannels.',
      },
      {
        storeId: flagship.id,
        name: 'Footwear',
        slug: 'footwear',
        description: 'Goodyear-welted heritage work boots built for resoling.',
      },
      {
        storeId: flagship.id,
        name: 'Bags & Travel',
        slug: 'bags-travel',
        description: 'Waxed cotton canvas weekender bags reinforced with saddle leather.',
      },
      {
        storeId: flagship.id,
        name: 'Leather Goods',
        slug: 'leather-goods',
        description: 'Full-grain vegetable-tanned belts and solid brass hardware.',
      },
      {
        storeId: partnerStore.id,
        name: 'Saddle Belts',
        slug: 'saddle-belts',
        description: 'Hand-burnished western belts cut from full-grain bridle hides.',
      },
    ])
    .returning();

  const catBySlug = Object.fromEntries(catRows.map((c) => [c.slug, c.id]));

  // Seed products using the 5 unique generated studio product photos
  const productRows = await db
    .insert(products)
    .values([
      {
        storeId: flagship.id,
        categoryId: catBySlug['outerwear-shirts'],
        sku: 'FND-DNM-001',
        name: '1954 Type II Selvedge Trucker Jacket',
        slug: '1954-type-ii-selvedge-trucker-jacket',
        description:
          'Cut from 14.5oz Japanese shuttle-loom raw indigo selvedge denim with pleated front seams, custom antique brass shank buttons, and golden tobacco bar-tack stitching. Designed to mold to its wearer over decades.',
        price: 1850000,
        stock: 18,
        material: '14.5oz Raw Indigo Selvedge',
        imageUrl: '/src/assets/images/product_denim_jacket_1798257979824.jpg',
        isActive: true,
      },
      {
        storeId: flagship.id,
        categoryId: catBySlug['footwear'],
        sku: 'FND-BOT-002',
        name: 'Ironworks 6-Inch Service Boot',
        slug: 'ironworks-6-inch-service-boot',
        description:
          'Hand-lasted from full-grain oil-tanned pull-up leather with a 360-degree Goodyear storm welt, solid brass speed hooks, stacked oak-bark leather heel, and lugged rubber outsole ready for decades of resoling.',
        price: 2950000,
        stock: 12,
        material: 'Chromexcel Pull-Up Leather',
        imageUrl: '/src/assets/images/product_leather_boots_1798257982261.jpg',
        isActive: true,
      },
      {
        storeId: flagship.id,
        categoryId: catBySlug['bags-travel'],
        sku: 'FND-BAG-003',
        name: 'Route 66 Waxed Canvas Weekender',
        slug: 'route-66-waxed-canvas-weekender',
        description:
          'Weather-resistant 18oz dry-waxed cotton twill duffel built with dual gusseted front pockets, thick vegetable-tanned bridle handles, brass roller buckles, and a detachable padded shoulder strap.',
        price: 1450000,
        stock: 15,
        material: '18oz Waxed Twill & Saddle Leather',
        imageUrl: '/src/assets/images/product_canvas_duffel_1798257980601.jpg',
        isActive: true,
      },
      {
        storeId: flagship.id,
        categoryId: catBySlug['outerwear-shirts'],
        sku: 'FND-FLN-004',
        name: 'Timberline Buffalo Check Flannel',
        slug: 'timberline-buffalo-check-flannel',
        description:
          'Double-brushed heavyweight 9.5oz wool-cotton blend woven in a heritage deep red and charcoal navy buffalo plaid. Finished with dual button-flap utility chest pockets and smoked horn buttons.',
        price: 785000,
        stock: 26,
        material: '9.5oz Wool-Cotton Flannel',
        imageUrl: '/src/assets/images/product_flannel_shirt_1798257982146.jpg',
        isActive: true,
      },
      {
        storeId: partnerStore.id,
        categoryId: catBySlug['saddle-belts'],
        sku: 'RRK-BLT-001',
        name: 'High Plains Bridle Garrison Belt',
        slug: 'high-plains-bridle-garrison-belt',
        description:
          'Cut from a single 4.5mm strip of vegetable-tanned cognac harness leather, hand-beveled, beeswax burnished, and riveted with a sand-cast antique brass western roller buckle.',
        price: 540000,
        stock: 34,
        material: '4.5mm Full-Grain Harness Leather',
        imageUrl: '/src/assets/images/product_leather_belt_1798257981569.jpg',
        isActive: true,
      },
    ])
    .returning();

  // Historical orders so Dashboard charts & reports show realistic figures immediately
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 24 * 60 * 60 * 1000);

  const sampleOrders = [
    {
      days: 12,
      storeId: flagship.id,
      orderNumber: 'ORD-2026-1001',
      customerName: 'Budi Santoso',
      customerWhatsapp: '081234560011',
      shippingAddress: 'Jl. Dago Pakar Barat No. 14, Bandung',
      items: [{ product: productRows[0], qty: 1 }],
      paymentStatus: 'paid',
      orderStatus: 'completed',
    },
    {
      days: 9,
      storeId: flagship.id,
      orderNumber: 'ORD-2026-1002',
      customerName: 'Raka Pratama',
      customerWhatsapp: '081398765421',
      shippingAddress: 'Jl. Senopati No. 88, Jakarta Selatan',
      items: [{ product: productRows[1], qty: 1 }, { product: productRows[3], qty: 1 }],
      paymentStatus: 'paid',
      orderStatus: 'shipped',
    },
    {
      days: 5,
      storeId: flagship.id,
      orderNumber: 'ORD-2026-1003',
      customerName: 'Nadia Kusuma',
      customerWhatsapp: '081700112233',
      shippingAddress: 'Jl. Diponegoro No. 23, Surabaya',
      items: [{ product: productRows[2], qty: 1 }],
      paymentStatus: 'paid',
      orderStatus: 'processing',
    },
    {
      days: 2,
      storeId: flagship.id,
      orderNumber: 'ORD-2026-1004',
      customerName: 'Dimas Wijaya',
      customerWhatsapp: '085612349988',
      shippingAddress: 'Jl. Kaliurang KM 7, Yogyakarta',
      items: [{ product: productRows[3], qty: 2 }],
      paymentStatus: 'paid',
      orderStatus: 'completed',
    },
    {
      days: 1,
      storeId: partnerStore.id,
      orderNumber: 'ORD-2026-1005',
      customerName: 'Hendra Saputra',
      customerWhatsapp: '082144556677',
      shippingAddress: 'Jl. Renon Raya No. 9, Denpasar',
      items: [{ product: productRows[4], qty: 2 }],
      paymentStatus: 'paid',
      orderStatus: 'shipped',
    },
  ];

  for (const s of sampleOrders) {
    const subtotal = s.items.reduce((acc, it) => acc + it.product.price * it.qty, 0);
    const shippingFee = subtotal >= 1500000 ? 0 : 25000;
    const totalAmount = subtotal + shippingFee;
    const createdAt = daysAgo(s.days);
    const txRef = `TRX-${s.orderNumber}`;

    const [createdOrder] = await db
      .insert(orders)
      .values({
        storeId: s.storeId,
        orderNumber: s.orderNumber,
        customerName: s.customerName,
        customerWhatsapp: s.customerWhatsapp,
        shippingAddress: s.shippingAddress,
        subtotal,
        shippingFee,
        totalAmount,
        paymentStatus: s.paymentStatus,
        orderStatus: s.orderStatus,
        createdAt,
        updatedAt: createdAt,
      })
      .returning();

    await db.insert(orderItems).values(
      s.items.map((it) => ({
        orderId: createdOrder.id,
        productId: it.product.id,
        productName: it.product.name,
        productSku: it.product.sku,
        unitPrice: it.product.price,
        quantity: it.qty,
        lineTotal: it.product.price * it.qty,
      })),
    );

    const qr = await generateDynamicQris({
      transactionRef: txRef,
      amount: totalAmount,
      merchantId: s.storeId === flagship.id ? 'ID1020260001' : 'ID1020260002',
      merchantName: s.storeId === flagship.id ? 'The Foundry & Co.' : 'Red Rock Leatherworks',
    });

    await db.insert(payments).values({
      orderId: createdOrder.id,
      transactionRef: txRef,
      provider: qr.provider,
      paymentMethod: 'qris',
      amount: totalAmount,
      currency: 'IDR',
      qrString: qr.qrString,
      qrUrl: qr.qrUrl,
      status: s.paymentStatus,
      midtransTransactionId: qr.midtransTransactionId,
      midtransPayload: qr.midtransPayload,
      paidAt: s.paymentStatus === 'paid' ? createdAt : null,
      expiresAt: new Date(createdAt.getTime() + 60 * 60 * 1000),
      createdAt,
      updatedAt: createdAt,
    });
  }

  await db.insert(activityLogs).values([
    {
      userId: seedAdmin?.id ?? null,
      storeId: flagship.id,
      actorEmail: 'admin@foundrymercantile.com',
      action: 'store.created',
      entityType: 'store',
      entityId: String(flagship.id),
      metadata: { name: flagship.name },
    },
    {
      userId: seedPartner?.id ?? null,
      storeId: partnerStore.id,
      actorEmail: 'clara@redrockgoods.com',
      action: 'product.published',
      entityType: 'product',
      entityId: 'RRK-BLT-001',
      metadata: { name: 'High Plains Bridle Garrison Belt' },
    },
    {
      storeId: flagship.id,
      actorEmail: 'midtrans-webhook',
      action: 'payment.paid',
      entityType: 'payment',
      entityId: 'TRX-ORD-2026-1004',
      metadata: { amount: 1570000 },
    },
  ]);

  console.log('Seed complete.');
}

export async function getFlagshipStore() {
  const rows = await db
    .select()
    .from(stores)
    .where(eq(stores.slug, 'the-foundry-co'))
    .limit(1);
  return rows[0] ?? null;
}
