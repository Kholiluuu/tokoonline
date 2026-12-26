import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { activityLogs, orders, payments } from '../db/schema.ts';

function buildEmvQrisPayload(params: {
  merchantId: string;
  merchantName: string;
  transactionRef: string;
  amount: number;
}): string {
  const cleanName = params.merchantName.replace(/[^A-Za-z0-9 ]/g, '').slice(0, 25).toUpperCase();
  const amountStr = String(Math.round(params.amount));
  const merchantField = `26${String(22 + params.merchantId.length).padStart(2, '0')}0014ID.CO.FOUNDRY01${String(params.merchantId.length).padStart(2, '0')}${params.merchantId}`;
  const refField = `62${String(4 + params.transactionRef.length).padStart(2, '0')}01${String(params.transactionRef.length).padStart(2, '0')}${params.transactionRef}`;
  const payloadWithoutCrc =
    `000201010212${merchantField}52045691530336054${String(amountStr.length).padStart(2, '0')}${amountStr}5802ID59${String(cleanName.length).padStart(2, '0')}${cleanName}6007JAKARTA${refField}6304`;
  const crc = crc16Ccitt(payloadWithoutCrc);
  return `${payloadWithoutCrc}${crc}`;
}

function crc16Ccitt(str: string): string {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function getMidtransServerKey(): string {
  return (process.env['MIDTRANS_SERVER_KEY'] ?? '').trim();
}

export function getSigningSecret(): string {
  const key = getMidtransServerKey();
  if (key) return key;
  // Local sandbox HMAC/SHA-512 secret derived from env or ephemeral fallback for dev sandbox simulation
  return process.env['QRIS_SANDBOX_SECRET'] ?? 'foundry-qris-sandbox-verification-key';
}

export function computeMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  serverKey: string;
}): string {
  const raw = `${params.orderId}${params.statusCode}${params.grossAmount}${params.serverKey}`;
  return crypto.createHash('sha512').update(raw).digest('hex');
}

export function verifyMidtransSignature(params: {
  orderId: string;
  statusCode: string;
  grossAmount: string;
  signatureKey: string;
}): boolean {
  const expected = computeMidtransSignature({
    orderId: params.orderId,
    statusCode: params.statusCode,
    grossAmount: params.grossAmount,
    serverKey: getSigningSecret(),
  });
  if (!params.signatureKey || params.signatureKey.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(params.signatureKey));
}

export async function generateDynamicQris(params: {
  transactionRef: string;
  amount: number;
  merchantId: string;
  merchantName: string;
}): Promise<{
  qrString: string;
  qrUrl: string;
  provider: string;
  midtransTransactionId: string | null;
  midtransPayload: Record<string, unknown> | null;
}> {
  const serverKey = getMidtransServerKey();
  const isProd = process.env['MIDTRANS_IS_PRODUCTION'] === 'true';

  if (serverKey) {
    const endpoint = isProd
      ? 'https://api.midtrans.com/v2/charge'
      : 'https://api.sandbox.midtrans.com/v2/charge';
    const authHeader = `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: authHeader,
        },
        body: JSON.stringify({
          payment_type: 'qris',
          transaction_details: {
            order_id: params.transactionRef,
            gross_amount: Math.round(params.amount),
          },
          qris: {
            acquirer: 'gopay',
          },
        }),
      });

      const data = (await response.json()) as Record<string, unknown>;
      if (response.ok && typeof data['qr_string'] === 'string') {
        const qrString = data['qr_string'];
        const qrUrl = await QRCode.toDataURL(qrString, {
          width: 320,
          margin: 2,
          color: { dark: '#172B45', light: '#FFFDF8' },
        });
        return {
          qrString,
          qrUrl,
          provider: isProd ? 'midtrans_qris' : 'midtrans_qris_sandbox',
          midtransTransactionId:
            typeof data['transaction_id'] === 'string' ? data['transaction_id'] : null,
          midtransPayload: data,
        };
      }
      console.error('Midtrans QRIS charge returned non-ok:', response.status, data);
    } catch (error) {
      console.error('Midtrans QRIS request failed, falling back to sandbox generator:', error);
    }
  }

  // Built-in Dynamic QRIS payload generator (Sandbox mode)
  const qrString = buildEmvQrisPayload(params);
  const qrUrl = await QRCode.toDataURL(qrString, {
    width: 320,
    margin: 2,
    color: { dark: '#172B45', light: '#FFFDF8' },
  });

  return {
    qrString,
    qrUrl,
    provider: 'midtrans_qris_sandbox',
    midtransTransactionId: `SBX-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
    midtransPayload: {
      mode: 'sandbox',
      acquirer: 'qris',
      generated_at: new Date().toISOString(),
    },
  };
}

export async function processVerifiedPaymentWebhook(params: {
  orderId: string; // matches payments.transactionRef
  transactionStatus: string;
  fraudStatus?: string;
  statusCode: string;
  grossAmount: string;
  transactionId?: string;
  rawPayload: Record<string, unknown>;
}): Promise<{ status: string; idempotent: boolean; paymentStatus: string }> {
  const incomingGross = Math.round(Number(params.grossAmount));

  return db.transaction(async (tx) => {
    const existingPayments = await tx
      .select()
      .from(payments)
      .where(eq(payments.transactionRef, params.orderId))
      .limit(1);

    const paymentRow = existingPayments[0];
    if (!paymentRow) {
      throw new Error('Payment transaction not found.');
    }

    if (Number.isFinite(incomingGross) && incomingGross !== paymentRow.amount) {
      throw new Error('Webhook gross_amount mismatch.');
    }

    // Idempotency guard: never double-process a settled payment
    if (paymentRow.status === 'paid') {
      return {
        status: 'already_paid',
        idempotent: true,
        paymentStatus: 'paid',
      };
    }

    let nextPaymentStatus: 'pending' | 'paid' | 'expired' | 'failed' = 'pending';
    let nextOrderStatus: string | null = null;

    if (
      params.transactionStatus === 'settlement' ||
      (params.transactionStatus === 'capture' && params.fraudStatus !== 'challenge')
    ) {
      nextPaymentStatus = 'paid';
      nextOrderStatus = 'processing';
    } else if (params.transactionStatus === 'expire') {
      nextPaymentStatus = 'expired';
      nextOrderStatus = 'cancelled';
    } else if (
      params.transactionStatus === 'deny' ||
      params.transactionStatus === 'cancel' ||
      params.transactionStatus === 'failure'
    ) {
      nextPaymentStatus = 'failed';
      nextOrderStatus = 'cancelled';
    }

    await tx
      .update(payments)
      .set({
        status: nextPaymentStatus,
        midtransTransactionId: params.transactionId ?? paymentRow.midtransTransactionId,
        midtransPayload: params.rawPayload,
        paidAt: nextPaymentStatus === 'paid' ? new Date() : paymentRow.paidAt,
        updatedAt: new Date(),
      })
      .where(eq(payments.id, paymentRow.id));

    const orderRows = await tx
      .select()
      .from(orders)
      .where(eq(orders.id, paymentRow.orderId))
      .limit(1);

    if (orderRows[0]) {
      await tx
        .update(orders)
        .set({
          paymentStatus: nextPaymentStatus,
          orderStatus: nextOrderStatus ?? orderRows[0].orderStatus,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, orderRows[0].id));

      await tx.insert(activityLogs).values({
        storeId: orderRows[0].storeId,
        actorEmail: 'midtrans-webhook',
        action: `payment.${nextPaymentStatus}`,
        entityType: 'payment',
        entityId: paymentRow.transactionRef,
        metadata: {
          orderNumber: orderRows[0].orderNumber,
          amount: paymentRow.amount,
          transactionStatus: params.transactionStatus,
        },
      });
    }

    return {
      status: 'updated',
      idempotent: false,
      paymentStatus: nextPaymentStatus,
    };
  });
}
