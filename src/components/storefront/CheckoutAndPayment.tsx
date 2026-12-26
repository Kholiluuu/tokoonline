import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  QrCode,
  RefreshCw,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { CartItem, OrderRecord } from '../../types/domain.ts';
import { formatDateTime, formatIDR } from '../../lib/format.ts';
import { StatusText } from '../ui/StatusText.tsx';

export function CheckoutView({
  items,
  shippingFlatRate,
  freeShippingMin,
  onBack,
  onOrderCreated,
  onToast,
}: {
  items: CartItem[];
  shippingFlatRate: number;
  freeShippingMin: number;
  onBack: () => void;
  onOrderCreated: (order: OrderRecord, sandboxMode: boolean) => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [customerName, setCustomerName] = useState('');
  const [customerWhatsapp, setCustomerWhatsapp] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const subtotal = items.reduce((s, i) => s + i.product.price * i.quantity, 0);
  const shippingFee = subtotal >= freeShippingMin ? 0 : shippingFlatRate;
  const total = subtotal + shippingFee;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customerName.trim() || !customerWhatsapp.trim() || !shippingAddress.trim()) {
      onToast('error', 'Please fill in your name, WhatsApp number, and shipping address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/storefront/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName,
          customerWhatsapp,
          shippingAddress,
          notes,
          items: items.map((i) => ({ productId: i.product.id, quantity: i.quantity })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('error', data.error || 'Checkout failed.');
        return;
      }
      const order: OrderRecord = {
        ...data.order,
        items: data.items,
        payment: data.payment,
      };
      onToast('success', `Order ${order.orderNumber} created. Complete QRIS payment below.`);
      onOrderCreated(order, Boolean(data.sandboxMode));
    } catch {
      onToast('error', 'Network error while submitting order.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-5xl mx-auto px-6 py-10">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-[#64615B] hover:text-[#172B45] mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Catalog</span>
      </button>

      <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#172B45] tracking-tight">
        Guest Checkout
      </h1>
      <p className="mt-1 text-sm text-[#64615B]">
        No account required. Enter your shipping details to generate a Dynamic QRIS payment code.
      </p>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10">
        <form onSubmit={handleSubmit} className="lg:col-span-7 space-y-5">
          <div>
            <label htmlFor="chk-name" className="block text-sm font-medium text-[#172B45] mb-1.5">
              Full Name
            </label>
            <input
              id="chk-name"
              type="text"
              required
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="e.g. Budi Santoso"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
            />
          </div>

          <div>
            <label htmlFor="chk-wa" className="block text-sm font-medium text-[#172B45] mb-1.5">
              WhatsApp Number
            </label>
            <input
              id="chk-wa"
              type="tel"
              required
              value={customerWhatsapp}
              onChange={(e) => setCustomerWhatsapp(e.target.value)}
              placeholder="e.g. 081234567890"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
            />
          </div>

          <div>
            <label htmlFor="chk-addr" className="block text-sm font-medium text-[#172B45] mb-1.5">
              Shipping Address
            </label>
            <textarea
              id="chk-addr"
              required
              rows={3}
              value={shippingAddress}
              onChange={(e) => setShippingAddress(e.target.value)}
              placeholder="Street name, house number, district, city, postal code"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
            />
          </div>

          <div>
            <label htmlFor="chk-notes" className="block text-sm font-medium text-[#172B45] mb-1.5">
              Order Notes (Optional)
            </label>
            <input
              id="chk-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Size preference or delivery instructions"
              className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
            />
          </div>

          <div className="pt-4 border-t border-[#E4DBC8]">
            <p className="text-sm font-semibold text-[#172B45] mb-2">Payment Method</p>
            <div className="flex items-start gap-3 p-4 bg-[#F5EBD7]/40 border border-[#172B45] rounded">
              <QrCode className="w-5 h-5 text-[#172B45] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[#172B45]">Dynamic QRIS (Midtrans)</p>
                <p className="text-xs text-[#64615B] mt-0.5">
                  Instant verification via GoPay, OVO, DANA, ShopeePay, BCA Mobile, or any QRIS-enabled app.
                </p>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || items.length === 0}
            className="w-full py-3.5 px-6 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-semibold rounded transition-colors disabled:opacity-50"
          >
            {submitting ? 'Generating QRIS Code...' : `Generate QRIS · ${formatIDR(total)}`}
          </button>
        </form>

        <div className="lg:col-span-5">
          <div className="border border-[#E4DBC8] bg-[#FFFDF8] rounded p-6">
            <h2 className="font-display text-xl font-semibold text-[#172B45] mb-4">
              Order Summary
            </h2>
            <ul className="divide-y divide-[#E4DBC8]">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="py-3 flex justify-between gap-4 text-sm">
                  <div>
                    <p className="font-medium text-[#292929]">{product.name}</p>
                    <p className="text-xs text-[#64615B] mt-0.5 font-mono">
                      Qty {quantity} × {formatIDR(product.price)}
                    </p>
                  </div>
                  <span className="font-mono font-medium text-[#172B45] tabular-nums shrink-0">
                    {formatIDR(product.price * quantity)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="mt-4 pt-4 border-t border-[#E4DBC8] space-y-2 text-sm">
              <div className="flex justify-between text-[#64615B]">
                <span>Subtotal</span>
                <span className="font-mono tabular-nums">{formatIDR(subtotal)}</span>
              </div>
              <div className="flex justify-between text-[#64615B]">
                <span>Shipping</span>
                <span className="font-mono tabular-nums">
                  {shippingFee === 0 ? 'Free' : formatIDR(shippingFee)}
                </span>
              </div>
              <div className="flex justify-between text-base font-semibold text-[#172B45] pt-2 border-t border-[#E4DBC8]">
                <span>Total Due</span>
                <span className="font-mono tabular-nums">{formatIDR(total)}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function QrisPaymentView({
  order: initialOrder,
  sandboxMode,
  onOrderUpdated,
  onContinueShopping,
  onToast,
}: {
  order: OrderRecord;
  sandboxMode: boolean;
  onOrderUpdated: (order: OrderRecord) => void;
  onContinueShopping: () => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [order, setOrder] = useState<OrderRecord>(initialOrder);
  const [checking, setChecking] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(900);

  useEffect(() => {
    setOrder(initialOrder);
  }, [initialOrder]);

  // Countdown timer for QRIS expiry
  useEffect(() => {
    const expires = order.payment?.expiresAt
      ? new Date(order.payment.expiresAt).getTime()
      : Date.now() + 15 * 60 * 1000;

    const tick = () => {
      const diff = Math.max(0, Math.floor((expires - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [order.payment?.expiresAt]);

  // Poll status while pending
  useEffect(() => {
    if (order.paymentStatus !== 'pending') return;
    const interval = window.setInterval(async () => {
      try {
        const res = await fetch(`/api/storefront/orders/${encodeURIComponent(order.orderNumber)}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.order) {
          setOrder(data.order);
          onOrderUpdated(data.order);
        }
      } catch {
        // Silent background poll
      }
    }, 6000);
    return () => window.clearInterval(interval);
  }, [order.orderNumber, order.paymentStatus, onOrderUpdated]);

  async function refreshStatus() {
    setChecking(true);
    try {
      const res = await fetch(`/api/storefront/orders/${encodeURIComponent(order.orderNumber)}`);
      const data = await res.json();
      if (res.ok && data.order) {
        setOrder(data.order);
        onOrderUpdated(data.order);
        onToast('success', `Current status: ${data.order.paymentStatus}`);
      }
    } catch {
      onToast('error', 'Could not check payment status.');
    } finally {
      setChecking(false);
    }
  }

  async function simulateSandbox(outcome: 'settlement' | 'expire') {
    if (!order.payment?.transactionRef) return;
    setSimulating(true);
    try {
      const res = await fetch('/api/payments/sandbox-confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionRef: order.payment.transactionRef, outcome }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast('error', data.error || 'Sandbox confirmation failed.');
        return;
      }
      await refreshStatus();
      onToast(
        'success',
        outcome === 'settlement'
          ? 'Payment verified via SHA-512 webhook.'
          : 'Payment marked expired via webhook.',
      );
    } catch {
      onToast('error', 'Network error.');
    } finally {
      setSimulating(false);
    }
  }

  function copyText(text: string, label: string) {
    navigator.clipboard?.writeText(text).then(
      () => onToast('success', `${label} copied to clipboard.`),
      () => onToast('error', 'Copy failed.'),
    );
  }

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');
  const isPaid = order.paymentStatus === 'paid';
  const isExpired = order.paymentStatus === 'expired' || order.paymentStatus === 'failed';

  return (
    <div className="max-w-3xl mx-auto px-6 py-10">
      <div className="border border-[#E4DBC8] bg-[#FFFDF8] rounded-md p-6 md:p-10">
        {isPaid ? (
          <div className="text-center py-4">
            <CheckCircle2 className="w-12 h-12 text-[#1E6B43] mx-auto mb-3" />
            <h1 className="font-display text-3xl md:text-4xl font-semibold text-[#172B45]">
              Order Confirmed
            </h1>
            <p className="mt-2 text-sm text-[#64615B]">
              Thank you, {order.customerName}. Your QRIS payment has been verified and the store is preparing your shipment.
            </p>
            <div className="mt-6 inline-flex items-center gap-3 text-xs font-mono text-[#172B45] border-y border-[#E4DBC8] py-2.5 px-4">
              <span>{order.orderNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{formatIDR(order.totalAmount)}</span>
              <span aria-hidden="true">·</span>
              <StatusText value={order.orderStatus} />
            </div>
          </div>
        ) : (
          <div className="flex flex-col md:flex-row gap-8 items-start">
            <div className="w-full md:w-72 shrink-0 flex flex-col items-center p-5 bg-[#F5EBD7]/40 border border-[#E4DBC8] rounded">
              <p className="font-display text-lg font-semibold text-[#172B45] tracking-wide mb-1">
                QRIS Payment
              </p>
              <p className="text-xs font-mono text-[#64615B] mb-4">
                {order.payment?.transactionRef}
              </p>
              {order.payment?.qrUrl ? (
                <img
                  src={order.payment.qrUrl}
                  alt={`QRIS code for order ${order.orderNumber}`}
                  className={`w-56 h-56 rounded border border-[#E4DBC8] bg-[#FFFDF8] p-2 ${
                    isExpired ? 'opacity-30 grayscale' : ''
                  }`}
                />
              ) : (
                <div className="w-56 h-56 flex items-center justify-center bg-[#F5EBD7] rounded">
                  <QrCode className="w-12 h-12 text-[#795548]" />
                </div>
              )}
              <div className="mt-4 text-center">
                <p className="text-xs text-[#64615B]">Amount to Pay</p>
                <p className="font-mono text-xl font-semibold text-[#172B45] tabular-nums">
                  {formatIDR(order.totalAmount)}
                </p>
                {!isExpired && (
                  <p className="mt-1 text-xs font-mono text-[#A83232] tabular-nums">
                    Expires in {mm}:{ss}
                  </p>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-5">
              <div>
                <div className="flex items-center justify-between gap-4">
                  <h1 className="font-display text-2xl md:text-3xl font-semibold text-[#172B45]">
                    Complete Payment
                  </h1>
                  <StatusText value={order.paymentStatus} />
                </div>
                <p className="mt-1 text-sm text-[#64615B]">
                  Scan the Dynamic QRIS code with your banking or e-wallet app. Status updates automatically once verified by webhook.
                </p>
              </div>

              <div className="space-y-2 text-sm border-y border-[#E4DBC8] py-4">
                <div className="flex justify-between gap-4">
                  <span className="text-[#64615B]">Order Number</span>
                  <button
                    type="button"
                    onClick={() => copyText(order.orderNumber, 'Order number')}
                    className="inline-flex items-center gap-1.5 font-mono font-medium text-[#172B45] hover:underline"
                  >
                    <span>{order.orderNumber}</span>
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#64615B]">Buyer</span>
                  <span className="text-[#292929] font-medium">{order.customerName}</span>
                </div>
                <div className="flex justify-between gap-4">
                  <span className="text-[#64615B]">WhatsApp</span>
                  <span className="font-mono text-[#292929]">{order.customerWhatsapp}</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={refreshStatus}
                  disabled={checking}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium border border-[#172B45] text-[#172B45] rounded hover:bg-[#172B45] hover:text-[#FFFDF8] transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
                  <span>Check Payment Status</span>
                </button>
              </div>

              {sandboxMode && !isExpired && (
                <div className="p-4 bg-[#F5EBD7]/60 border border-[#E4DBC8] rounded space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#172B45]">
                    <ShieldCheck className="w-4 h-4 text-[#795548]" />
                    <span>Sandbox Webhook Tester</span>
                  </div>
                  <p className="text-xs text-[#64615B]">
                    Triggers a SHA-512 signed webhook notification on the server to settle this transaction idempotently.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => simulateSandbox('settlement')}
                      className="px-3.5 py-2 text-xs font-semibold bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] rounded transition-colors disabled:opacity-50"
                    >
                      {simulating ? 'Verifying...' : 'Simulate Paid QRIS'}
                    </button>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={() => simulateSandbox('expire')}
                      className="px-3.5 py-2 text-xs font-medium border border-[#A83232]/40 text-[#A83232] hover:bg-[#A83232]/5 rounded transition-colors disabled:opacity-50"
                    >
                      Simulate Expired
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Receipt Summary */}
        <div className="mt-8 pt-6 border-t border-[#E4DBC8]">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-lg font-semibold text-[#172B45]">Order Items</h2>
            <span className="text-xs text-[#64615B]">{formatDateTime(order.createdAt)}</span>
          </div>
          <ul className="divide-y divide-[#E4DBC8] text-sm">
            {(order.items ?? []).map((it) => (
              <li key={it.id ?? it.productName} className="py-2.5 flex justify-between gap-4">
                <span className="text-[#292929]">
                  {it.productName} <span className="text-[#64615B] font-mono">× {it.quantity}</span>
                </span>
                <span className="font-mono text-[#172B45] tabular-nums">
                  {formatIDR(it.lineTotal)}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-4 pt-3 border-t border-[#E4DBC8] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="text-xs text-[#64615B]">
              Shipping to: <span className="text-[#292929]">{order.shippingAddress}</span>
            </div>
            <button
              type="button"
              onClick={onContinueShopping}
              className="px-5 py-2.5 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-sm font-medium rounded transition-colors whitespace-nowrap"
            >
              Continue Shopping
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TrackOrderView({
  onOrderFound,
  onBack,
  onToast,
}: {
  onOrderFound: (order: OrderRecord, sandboxMode: boolean) => void;
  onBack: () => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/storefront/orders/${encodeURIComponent(query.trim())}`);
      const data = await res.json();
      if (!res.ok) {
        onToast('error', data.error || 'Order not found.');
        return;
      }
      onOrderFound(data.order, Boolean(data.sandboxMode));
    } catch {
      onToast('error', 'Failed to look up order.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl mx-auto px-6 py-16">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-[#64615B] hover:text-[#172B45] mb-6 transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Store</span>
      </button>
      <h1 className="font-display text-3xl font-semibold text-[#172B45]">Track Order</h1>
      <p className="mt-2 text-sm text-[#64615B]">
        Enter your order number (for example, <span className="font-mono text-[#172B45]">ORD-2026-1001</span>) to check payment verification and shipment status.
      </p>
      <form onSubmit={handleLookup} className="mt-6 flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#64615B] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ORD-2026-..."
            className="w-full pl-10 pr-3 py-2.5 text-sm font-mono bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-5 py-2.5 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-sm font-medium rounded transition-colors disabled:opacity-50 whitespace-nowrap"
        >
          {loading ? 'Searching...' : 'Find Order'}
        </button>
      </form>
    </div>
  );
}
