import { useMemo, useState } from 'react';
import { ArrowLeft, Minus, Plus, Search, ShoppingBag, ShieldCheck, Truck, Award } from 'lucide-react';
import type { CartItem, Category, OrderRecord, Product, StoreInfo } from '../../types/domain.ts';
import { formatIDR } from '../../lib/format.ts';
import { ProductImage } from '../ui/ProductImage.tsx';
import { CartDrawer } from './CartDrawer.tsx';
import { CheckoutView, QrisPaymentView, TrackOrderView } from './CheckoutAndPayment.tsx';

type StorefrontPage = 'catalog' | 'detail' | 'checkout' | 'payment' | 'track';

const HERO_IMAGE = '/src/assets/images/hero_mercantile_banner_1798257980551.jpg';

export function StorefrontView({
  products,
  categories,
  stores,
  loading,
  error,
  shippingFlatRate,
  freeShippingMin,
  cart,
  sandboxMode,
  onAddToCart,
  onUpdateCartQty,
  onRemoveCartItem,
  onClearCart,
  onOpenDashboard,
  onRetryCatalog,
  onToast,
}: {
  products: Product[];
  categories: Category[];
  stores: StoreInfo[];
  loading: boolean;
  error: string | null;
  shippingFlatRate: number;
  freeShippingMin: number;
  cart: CartItem[];
  sandboxMode: boolean;
  onAddToCart: (product: Product, qty?: number) => void;
  onUpdateCartQty: (productId: number, qty: number) => void;
  onRemoveCartItem: (productId: number) => void;
  onClearCart: () => void;
  onOpenDashboard: () => void;
  onRetryCatalog: () => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [page, setPage] = useState<StorefrontPage>('catalog');
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);
  const [activeSandbox, setActiveSandbox] = useState(sandboxMode);
  const [detailQty, setDetailQty] = useState(1);
  const [bagOpen, setBagOpen] = useState(false);

  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState('all');

  const uniqueCategoryTabs = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) {
      if (!map.has(c.slug)) map.set(c.slug, c.name);
    }
    return Array.from(map.entries()).map(([slug, name]) => ({ slug, name }));
  }, [categories]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = activeCategory === 'all' || p.categorySlug === activeCategory;
      const searchMatch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q) ||
        (p.material ?? '').toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q);
      return catMatch && searchMatch;
    });
  }, [products, search, activeCategory]);

  const totalBagCount = cart.reduce((s, i) => s + i.quantity, 0);

  function openProductDetail(product: Product) {
    setSelectedProduct(product);
    setDetailQty(1);
    setPage('detail');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF8] text-[#292929]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-[#FFFDF8]/95 backdrop-blur-sm border-b border-[#E4DBC8]">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => {
              setPage('catalog');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-xl font-bold tracking-wide text-[#172B45] whitespace-nowrap shrink-0"
          >
            The Foundry &amp; Co.
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#64615B]">
            <button
              type="button"
              onClick={() => {
                setPage('catalog');
                setTimeout(() => {
                  document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' });
                }, 40);
              }}
              className="hover:text-[#172B45] transition-colors whitespace-nowrap shrink-0"
            >
              Catalog
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('catalog');
                setTimeout(() => {
                  document.getElementById('heritage-section')?.scrollIntoView({ behavior: 'smooth' });
                }, 40);
              }}
              className="hover:text-[#172B45] transition-colors whitespace-nowrap shrink-0"
            >
              Heritage
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('track');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#172B45] transition-colors whitespace-nowrap shrink-0"
            >
              Track Order
            </button>
            <button
              type="button"
              onClick={onOpenDashboard}
              className="hover:text-[#172B45] transition-colors whitespace-nowrap shrink-0"
            >
              Dashboard
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setBagOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">Bag ({totalBagCount})</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {page === 'checkout' && (
          <CheckoutView
            items={cart}
            shippingFlatRate={shippingFlatRate}
            freeShippingMin={freeShippingMin}
            onBack={() => setPage('catalog')}
            onOrderCreated={(ord, isSandbox) => {
              setActiveOrder(ord);
              setActiveSandbox(isSandbox);
              onClearCart();
              setPage('payment');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onToast={onToast}
          />
        )}

        {page === 'payment' && activeOrder && (
          <QrisPaymentView
            order={activeOrder}
            sandboxMode={activeSandbox}
            onOrderUpdated={(updated) => setActiveOrder(updated)}
            onContinueShopping={() => {
              setPage('catalog');
              onRetryCatalog();
            }}
            onToast={onToast}
          />
        )}

        {page === 'track' && (
          <TrackOrderView
            onBack={() => setPage('catalog')}
            onOrderFound={(ord, isSandbox) => {
              setActiveOrder(ord);
              setActiveSandbox(isSandbox);
              setPage('payment');
            }}
            onToast={onToast}
          />
        )}

        {page === 'detail' && selectedProduct && (
          <div className="max-w-6xl mx-auto px-6 py-10">
            <button
              type="button"
              onClick={() => setPage('catalog')}
              className="inline-flex items-center gap-2 text-sm text-[#64615B] hover:text-[#172B45] mb-8 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back to Catalog</span>
            </button>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-7">
                <ProductImage
                  src={selectedProduct.imageUrl}
                  alt={selectedProduct.name}
                  className="w-full aspect-[4/3] object-cover rounded border border-[#E4DBC8] bg-[#F5EBD7]"
                />
              </div>

              <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
                <div>
                  <div className="flex items-center gap-2 text-xs text-[#795548]">
                    <span>{selectedProduct.categoryName || 'Mercantile'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{selectedProduct.sku}</span>
                  </div>
                  <h1 className="mt-2 font-display text-3xl md:text-4xl font-semibold text-[#172B45] leading-tight">
                    {selectedProduct.name}
                  </h1>
                  <p className="mt-3 font-mono text-2xl font-semibold text-[#172B45] tabular-nums">
                    {formatIDR(selectedProduct.price)}
                  </p>
                </div>

                <p className="text-sm text-[#292929] leading-relaxed">
                  {selectedProduct.description}
                </p>

                <dl className="border-y border-[#E4DBC8] py-4 space-y-2.5 text-sm">
                  {selectedProduct.material && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-[#64615B]">Material</dt>
                      <dd className="text-[#292929] font-medium text-right">{selectedProduct.material}</dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#64615B]">Merchant</dt>
                    <dd className="text-[#292929] font-medium text-right">{selectedProduct.storeName || 'The Foundry & Co.'}</dd>
                  </div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-[#64615B]">Availability</dt>
                    <dd className={`font-medium font-mono tabular-nums ${selectedProduct.stock > 0 ? 'text-[#1E6B43]' : 'text-[#A83232]'}`}>
                      {selectedProduct.stock > 0 ? `${selectedProduct.stock} in stock` : 'Out of stock'}
                    </dd>
                  </div>
                </dl>

                <div className="flex items-center gap-4">
                  <div className="inline-flex items-center border border-[#E4DBC8] rounded bg-[#FFFDF8]">
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                      className="p-3 text-[#292929] hover:bg-[#F5EBD7]/60 transition-colors"
                      aria-label="Decrease quantity"
                    >
                      <Minus className="w-4 h-4" />
                    </button>
                    <span className="px-4 text-sm font-mono font-semibold tabular-nums">
                      {detailQty}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDetailQty((q) => Math.min(selectedProduct.stock, q + 1))}
                      disabled={detailQty >= selectedProduct.stock}
                      className="p-3 text-[#292929] hover:bg-[#F5EBD7]/60 transition-colors disabled:opacity-40"
                      aria-label="Increase quantity"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={selectedProduct.stock <= 0}
                    onClick={() => {
                      onAddToCart(selectedProduct, detailQty);
                      setBagOpen(true);
                    }}
                    className="flex-1 py-3 px-6 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-semibold rounded transition-colors disabled:opacity-50"
                  >
                    {selectedProduct.stock > 0 ? 'Add to Bag' : 'Sold Out'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {page === 'catalog' && (
          <>
            {/* Section 1: Hero Showcase */}
            <section className="relative bg-[#172B45] overflow-hidden">
              <div className="relative h-[460px] md:h-[540px] w-full">
                <img
                  src={HERO_IMAGE}
                  alt="The Foundry & Co. American heritage mercantile interior"
                  referrerPolicy="no-referrer"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#172B45]/90 via-[#172B45]/50 to-[#172B45]/25" />
                <div className="relative z-10 max-w-7xl mx-auto px-6 h-full flex flex-col justify-end pb-14 md:pb-20">
                  <p className="text-xs md:text-sm font-medium text-[#F5EBD7] tracking-wider mb-3">
                    American Heritage Goods · Small-Batch Workwear &amp; Leather
                  </p>
                  <h1 className="font-display text-4xl sm:text-5xl md:text-6xl font-bold text-[#FFFDF8] leading-[1.05] max-w-2xl text-balance">
                    Built to Outlast Every Season.
                  </h1>
                  <p className="mt-4 text-sm md:text-base text-[#F5EBD7]/90 max-w-lg leading-relaxed">
                    Selvedge denim, Goodyear-welted boots, waxed canvas travel gear, and hand-burnished saddle leather. Order directly with instant QRIS payment.
                  </p>
                  <div className="mt-7 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById('catalog-section')?.scrollIntoView({ behavior: 'smooth' })
                      }
                      className="px-6 py-3 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-semibold rounded transition-colors"
                    >
                      Explore Catalog
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* Section 2: Featured Product Catalog */}
            <section id="catalog-section" className="max-w-7xl mx-auto px-6 py-16 md:py-20">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-[#E4DBC8]">
                <div>
                  <h2 className="font-display text-3xl md:text-4xl font-semibold text-[#172B45]">
                    Current Goods
                  </h2>
                  <p className="mt-1 text-sm text-[#64615B]">
                    {filteredProducts.length} items across {stores.length} verified heritage merchants
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#64615B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search goods, SKU, material..."
                      aria-label="Search products"
                      className="w-full sm:w-64 pl-9 pr-3 py-2 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                    />
                  </div>
                </div>
              </div>

              {/* Interactive Category Filter Controls */}
              <div className="mt-6 flex items-center gap-1.5 overflow-x-auto pb-2">
                <button
                  type="button"
                  onClick={() => setActiveCategory('all')}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    activeCategory === 'all'
                      ? 'bg-[#172B45] text-[#FFFDF8]'
                      : 'text-[#64615B] hover:text-[#172B45] hover:bg-[#F5EBD7]/60'
                  }`}
                >
                  All Goods
                </button>
                {uniqueCategoryTabs.map((cat) => (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => setActiveCategory(cat.slug)}
                    className={`px-3.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                      activeCategory === cat.slug
                        ? 'bg-[#172B45] text-[#FFFDF8]'
                        : 'text-[#64615B] hover:text-[#172B45] hover:bg-[#F5EBD7]/60'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>

              {loading ? (
                <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8">
                  {[1, 2, 3].map((n) => (
                    <div key={n} className="animate-pulse">
                      <div className="aspect-[4/3] bg-[#F5EBD7] rounded" />
                      <div className="mt-4 h-3 w-24 bg-[#F5EBD7] rounded" />
                      <div className="mt-2 h-5 w-48 bg-[#F5EBD7] rounded" />
                      <div className="mt-2 h-4 w-28 bg-[#F5EBD7] rounded" />
                    </div>
                  ))}
                </div>
              ) : error ? (
                <div className="mt-10 py-14 text-center border border-[#E4DBC8] rounded bg-[#FFFDF8]">
                  <p className="text-sm text-[#A83232] mb-4">{error}</p>
                  <button
                    type="button"
                    onClick={onRetryCatalog}
                    className="px-4 py-2 text-sm font-medium bg-[#172B45] text-[#FFFDF8] rounded"
                  >
                    Retry Loading
                  </button>
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="mt-10 py-16 text-center border border-[#E4DBC8] rounded bg-[#FFFDF8]">
                  <p className="font-display text-xl text-[#172B45]">No matching goods found</p>
                  <p className="mt-1 text-sm text-[#64615B]">
                    Try clearing your search or selecting a different category.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setActiveCategory('all');
                    }}
                    className="mt-4 px-4 py-2 text-xs font-medium border border-[#172B45] text-[#172B45] rounded hover:bg-[#172B45] hover:text-[#FFFDF8] transition-colors"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-12">
                  {filteredProducts.map((product) => (
                    <article key={product.id} className="group flex flex-col">
                      <button
                        type="button"
                        onClick={() => openProductDetail(product)}
                        className="block w-full overflow-hidden rounded border border-[#E4DBC8] bg-[#F5EBD7] text-left focus-visible:outline-2 focus-visible:outline-[#172B45]"
                      >
                        <ProductImage
                          src={product.imageUrl}
                          alt={product.name}
                          className="w-full aspect-[4/3] object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </button>

                      <div className="mt-4 flex-1 flex flex-col">
                        <div className="flex items-center gap-2 text-xs text-[#795548]">
                          <span>{product.categoryName || 'Mercantile'}</span>
                          <span aria-hidden="true">·</span>
                          <span>{product.storeName || 'The Foundry & Co.'}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          className="mt-1 text-left text-base font-semibold text-[#172B45] group-hover:text-[#A83232] transition-colors leading-snug"
                        >
                          {product.name}
                        </button>
                        <div className="mt-auto pt-3 flex items-center justify-between gap-4">
                          <span className="font-mono text-sm font-semibold text-[#292929] tabular-nums">
                            {formatIDR(product.price)}
                          </span>
                          <button
                            type="button"
                            disabled={product.stock <= 0}
                            onClick={() => {
                              onAddToCart(product, 1);
                              setBagOpen(true);
                            }}
                            className="text-xs font-semibold text-[#172B45] hover:text-[#A83232] underline underline-offset-4 transition-colors disabled:opacity-40 whitespace-nowrap"
                          >
                            {product.stock > 0 ? 'Add to Bag' : 'Sold Out'}
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* Section 3: Craftsmanship & Heritage Standards */}
            <section id="heritage-section" className="bg-[#F5EBD7]/55 border-y border-[#E4DBC8]">
              <div className="max-w-7xl mx-auto px-6 py-16 md:py-20 grid grid-cols-1 md:grid-cols-3 gap-10">
                <div>
                  <Award className="w-6 h-6 text-[#A83232] mb-4" />
                  <h3 className="font-display text-xl font-semibold text-[#172B45]">
                    Built for Repair
                  </h3>
                  <p className="mt-2 text-sm text-[#64615B] leading-relaxed">
                    Every boot, jacket, and saddle belt is selected for natural aging—Goodyear storm welts, solid brass hardware, and heavyweight shuttle-loom twill.
                  </p>
                </div>
                <div>
                  <ShieldCheck className="w-6 h-6 text-[#172B45] mb-4" />
                  <h3 className="font-display text-xl font-semibold text-[#172B45]">
                    Instant QRIS Checkout
                  </h3>
                  <p className="mt-2 text-sm text-[#64615B] leading-relaxed">
                    No customer sign-up required. Every order generates a unique Dynamic QRIS code verified directly by server-side webhook signatures.
                  </p>
                </div>
                <div>
                  <Truck className="w-6 h-6 text-[#795548] mb-4" />
                  <h3 className="font-display text-xl font-semibold text-[#172B45]">
                    Complimentary Delivery
                  </h3>
                  <p className="mt-2 text-sm text-[#64615B] leading-relaxed">
                    Orders above {formatIDR(freeShippingMin)} ship nationwide free of charge with direct order lookup using your order number.
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="bg-[#172B45] text-[#F5EBD7]">
        <div className="max-w-7xl mx-auto px-6 py-12 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <p className="font-display text-xl font-bold tracking-wide text-[#FFFDF8]">
              The Foundry &amp; Co.
            </p>
            <p className="mt-1 text-xs text-[#F5EBD7]/70">
              American Heritage Mercantile · Small-Batch Goods &amp; Multi-Store Management
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-[#F5EBD7]/85">
            <button
              type="button"
              onClick={() => {
                setPage('catalog');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#FFFDF8] transition-colors"
            >
              Storefront
            </button>
            <button
              type="button"
              onClick={() => {
                setPage('track');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="hover:text-[#FFFDF8] transition-colors"
            >
              Track Order
            </button>
            <button
              type="button"
              onClick={onOpenDashboard}
              className="hover:text-[#FFFDF8] underline underline-offset-4 transition-colors"
            >
              Store &amp; Admin Dashboard
            </button>
          </div>
        </div>
      </footer>

      <CartDrawer
        open={bagOpen}
        items={cart}
        shippingFlatRate={shippingFlatRate}
        freeShippingMin={freeShippingMin}
        onClose={() => setBagOpen(false)}
        onUpdateQty={onUpdateCartQty}
        onRemove={onRemoveCartItem}
        onCheckout={() => {
          setBagOpen(false);
          setPage('checkout');
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
      />
    </div>
  );
}
