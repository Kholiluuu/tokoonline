import { Minus, Plus, Trash2, X, ShoppingBag } from 'lucide-react';
import type { CartItem } from '../../types/domain.ts';
import { formatIDR } from '../../lib/format.ts';
import { ProductImage } from '../ui/ProductImage.tsx';

export function CartDrawer({
  open,
  items,
  shippingFlatRate,
  freeShippingMin,
  onClose,
  onUpdateQty,
  onRemove,
  onCheckout,
}: {
  open: boolean;
  items: CartItem[];
  shippingFlatRate: number;
  freeShippingMin: number;
  onClose: () => void;
  onUpdateQty: (productId: number, qty: number) => void;
  onRemove: (productId: number) => void;
  onCheckout: () => void;
}) {
  if (!open) return null;

  const subtotal = items.reduce((sum, i) => sum + i.product.price * i.quantity, 0);
  const shippingFee = items.length === 0 ? 0 : subtotal >= freeShippingMin ? 0 : shippingFlatRate;
  const total = subtotal + shippingFee;
  const remainingForFree = Math.max(0, freeShippingMin - subtotal);

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 bg-[#172B45]/45 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className="relative z-10 w-full max-w-md bg-[#FFFDF8] border-l border-[#E4DBC8] flex flex-col h-full shadow-2xl"
        aria-label="Shopping bag"
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#E4DBC8]">
          <div className="flex items-center gap-2.5">
            <ShoppingBag className="w-5 h-5 text-[#172B45]" />
            <h2 className="font-display text-xl font-semibold text-[#172B45] tracking-tight">
              Your Bag ({items.reduce((a, b) => a + b.quantity, 0)})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-[#64615B] hover:text-[#172B45] p-1 transition-colors"
            aria-label="Close bag"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5">
          {items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center py-12">
              <ShoppingBag className="w-10 h-10 text-[#795548]/40 mb-4" />
              <p className="font-display text-lg text-[#172B45]">Your bag is empty</p>
              <p className="mt-1 text-sm text-[#64615B] max-w-xs">
                Browse our small-batch denim, boots, canvas bags, and saddle leather goods.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-[#E4DBC8]">
              {items.map(({ product, quantity }) => (
                <li key={product.id} className="py-4 flex gap-4">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    className="w-20 h-20 object-cover rounded border border-[#E4DBC8] shrink-0"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#172B45] leading-snug">
                        {product.name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => onRemove(product.id)}
                        className="text-[#64615B] hover:text-[#A83232] transition-colors shrink-0 p-0.5"
                        aria-label={`Remove ${product.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-[#64615B] font-mono mt-0.5">{product.sku}</p>
                    <div className="mt-3 flex items-center justify-between">
                      <div className="inline-flex items-center border border-[#E4DBC8] rounded bg-[#FFFDF8]">
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, quantity - 1)}
                          className="p-1.5 text-[#292929] hover:bg-[#F5EBD7]/60 transition-colors"
                          aria-label="Decrease quantity"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="px-3 text-xs font-mono font-medium tabular-nums">
                          {quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => onUpdateQty(product.id, Math.min(product.stock, quantity + 1))}
                          disabled={quantity >= product.stock}
                          className="p-1.5 text-[#292929] hover:bg-[#F5EBD7]/60 transition-colors disabled:opacity-40"
                          aria-label="Increase quantity"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <span className="text-sm font-mono font-semibold text-[#172B45] tabular-nums">
                        {formatIDR(product.price * quantity)}
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {items.length > 0 && (
          <div className="border-t border-[#E4DBC8] bg-[#F5EBD7]/45 px-6 py-5 space-y-3">
            <p className="text-xs text-[#795548]">
              {remainingForFree === 0
                ? 'Complimentary nationwide shipping unlocked.'
                : `Add ${formatIDR(remainingForFree)} more for complimentary shipping.`}
            </p>
            <div className="space-y-1.5 text-sm">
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
                <span>Total</span>
                <span className="font-mono tabular-nums">{formatIDR(total)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onCheckout}
              className="w-full py-3 px-4 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-semibold rounded transition-colors"
            >
              Proceed to QRIS Checkout
            </button>
            <p className="text-[11px] text-center text-[#64615B]">
              No customer account required. Pay securely via Dynamic QRIS.
            </p>
          </div>
        )}
      </aside>
    </div>
  );
}
