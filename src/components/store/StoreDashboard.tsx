import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BarChart3,
  Download,
  Edit2,
  FolderTree,
  LayoutDashboard,
  Package,
  Plus,
  Printer,
  Receipt,
  Settings,
  ShoppingCart,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AuthUserProfile,
  Category,
  DashboardSummary,
  OrderRecord,
  OrderStatus,
  PaymentRecord,
  Product,
  SalesReportResponse,
  StoreInfo,
  StoreSettings,
} from '../../types/domain.ts';
import { authFetch } from '../../lib/auth.ts';
import { downloadCsv, formatDateTime, formatIDR } from '../../lib/format.ts';
import { ConfirmModal } from '../ui/ConfirmModal.tsx';
import { ProductImage } from '../ui/ProductImage.tsx';
import { StatusText } from '../ui/StatusText.tsx';

type StoreTab =
  | 'overview'
  | 'products'
  | 'categories'
  | 'orders'
  | 'transactions'
  | 'reports'
  | 'settings';

export function StoreDashboard({
  user,
  stores,
  onToast,
}: {
  user: AuthUserProfile;
  stores: StoreInfo[];
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [tab, setTab] = useState<StoreTab>('overview');
  const [selectedStoreId, setSelectedStoreId] = useState<number | null>(
    user.storeId ?? stores[0]?.id ?? null,
  );

  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [transactions, setTransactions] = useState<PaymentRecord[]>([]);
  const [settings, setSettings] = useState<StoreSettings | null>(null);
  const [report, setReport] = useState<SalesReportResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Report filters
  const [reportPeriod, setReportPeriod] = useState<'daily' | 'monthly' | 'yearly'>('daily');
  const [reportFrom, setReportFrom] = useState(
    new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
  );
  const [reportTo, setReportTo] = useState(new Date().toISOString().slice(0, 10));

  // Product modal state
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState({
    name: '',
    sku: '',
    categoryId: '' as string,
    description: '',
    material: '',
    price: '',
    stock: '',
    imageUrl: '',
    isActive: true,
  });
  const [uploadingImage, setUploadingImage] = useState(false);

  // Category modal state
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [catForm, setCatForm] = useState({ name: '', description: '' });

  // Order detail modal
  const [activeOrder, setActiveOrder] = useState<OrderRecord | null>(null);

  // Confirm delete modal
  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'product' | 'category';
    id: number;
    label: string;
  } | null>(null);

  const storeQuery = selectedStoreId ? `?storeId=${selectedStoreId}` : '';

  const fetchTabData = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'overview') {
        const res = await authFetch(`/api/store/summary${storeQuery}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load summary.');
        setSummary(data);
      } else if (tab === 'products') {
        const [pRes, cRes] = await Promise.all([
          authFetch(`/api/store/products${storeQuery}`),
          authFetch(`/api/store/categories${storeQuery}`),
        ]);
        const pData = await pRes.json();
        const cData = await cRes.json();
        if (!pRes.ok) throw new Error(pData.error || 'Failed to load products.');
        setProducts(pData.products ?? []);
        setCategories(cData.categories ?? []);
      } else if (tab === 'categories') {
        const res = await authFetch(`/api/store/categories${storeQuery}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load categories.');
        setCategories(data.categories ?? []);
      } else if (tab === 'orders') {
        const res = await authFetch(`/api/store/orders${storeQuery}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load orders.');
        setOrders(data.orders ?? []);
      } else if (tab === 'transactions') {
        const res = await authFetch(`/api/store/transactions${storeQuery}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load transactions.');
        setTransactions(data.transactions ?? []);
      } else if (tab === 'reports') {
        const q = new URLSearchParams({
          period: reportPeriod,
          from: reportFrom,
          to: reportTo,
          ...(selectedStoreId ? { storeId: String(selectedStoreId) } : {}),
        });
        const res = await authFetch(`/api/store/reports?${q.toString()}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load report.');
        setReport(data);
      } else if (tab === 'settings') {
        const res = await authFetch(`/api/store/settings${storeQuery}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load settings.');
        setSettings(data.settings);
      }
    } catch (error) {
      onToast('error', error instanceof Error ? error.message : 'Request failed.');
    } finally {
      setLoading(false);
    }
  }, [tab, storeQuery, reportPeriod, reportFrom, reportTo, selectedStoreId, onToast]);

  useEffect(() => {
    fetchTabData();
  }, [fetchTabData]);

  function openNewProduct() {
    setEditingProduct(null);
    setProdForm({
      name: '',
      sku: '',
      categoryId: categories[0]?.id ? String(categories[0].id) : '',
      description: '',
      material: '',
      price: '',
      stock: '10',
      imageUrl: '',
      isActive: true,
    });
    setProductModalOpen(true);
  }

  function openEditProduct(p: Product) {
    setEditingProduct(p);
    setProdForm({
      name: p.name,
      sku: p.sku,
      categoryId: p.categoryId ? String(p.categoryId) : '',
      description: p.description ?? '',
      material: p.material ?? '',
      price: String(p.price),
      stock: String(p.stock),
      imageUrl: p.imageUrl ?? '',
      isActive: p.isActive,
    });
    setProductModalOpen(true);
  }

  async function handleImageUpload(file: File | undefined) {
    if (!file) return;
    setUploadingImage(true);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const res = await authFetch('/api/store/upload', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');
      setProdForm((prev) => ({ ...prev, imageUrl: data.url }));
      onToast('success', 'Product image uploaded.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Image upload failed.');
    } finally {
      setUploadingImage(false);
    }
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    const payload = {
      name: prodForm.name,
      sku: prodForm.sku,
      categoryId: prodForm.categoryId ? Number(prodForm.categoryId) : null,
      description: prodForm.description,
      material: prodForm.material,
      price: Math.round(Number(prodForm.price)),
      stock: Math.round(Number(prodForm.stock)),
      imageUrl: prodForm.imageUrl || null,
      isActive: prodForm.isActive,
    };

    try {
      const url = editingProduct
        ? `/api/store/products/${editingProduct.id}${storeQuery}`
        : `/api/store/products${storeQuery}`;
      const res = await authFetch(url, {
        method: editingProduct ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save product.');
      setProductModalOpen(false);
      onToast('success', editingProduct ? 'Product updated.' : 'Product created.');
      fetchTabData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save product.');
    }
  }

  async function handleSaveCategory(e: FormEvent) {
    e.preventDefault();
    try {
      const url = editingCategory
        ? `/api/store/categories/${editingCategory.id}${storeQuery}`
        : `/api/store/categories${storeQuery}`;
      const res = await authFetch(url, {
        method: editingCategory ? 'PUT' : 'POST',
        body: JSON.stringify(catForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save category.');
      setCategoryModalOpen(false);
      onToast('success', editingCategory ? 'Category updated.' : 'Category created.');
      fetchTabData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to save category.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    try {
      const path =
        deleteTarget.type === 'product'
          ? `/api/store/products/${deleteTarget.id}${storeQuery}`
          : `/api/store/categories/${deleteTarget.id}${storeQuery}`;
      const res = await authFetch(path, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed.');
      onToast('success', `${deleteTarget.label} deleted.`);
      setDeleteTarget(null);
      fetchTabData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  }

  async function handleOrderStatusChange(orderId: number, orderStatus: OrderStatus) {
    try {
      const res = await authFetch(`/api/store/orders/${orderId}/status${storeQuery}`, {
        method: 'PATCH',
        body: JSON.stringify({ orderStatus }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update status.');
      onToast('success', `Order updated to ${orderStatus}.`);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? { ...o, orderStatus } : o)));
      if (activeOrder?.id === orderId) {
        setActiveOrder({ ...activeOrder, orderStatus });
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Status update failed.');
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    try {
      const res = await authFetch(`/api/store/settings${storeQuery}`, {
        method: 'PUT',
        body: JSON.stringify({
          siteName: settings.siteName,
          tagline: settings.tagline ?? '',
          qrisMode: settings.qrisMode,
          merchantId: settings.merchantId ?? '',
          shippingFlatRate: Number(settings.shippingFlatRate),
          freeShippingMin: Number(settings.freeShippingMin),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save settings.');
      setSettings(data.settings);
      onToast('success', 'Store settings saved.');
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Settings save failed.');
    }
  }

  const navItems: Array<{ id: StoreTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'products', label: 'Products', icon: Package },
    { id: 'categories', label: 'Categories', icon: FolderTree },
    { id: 'orders', label: 'Orders', icon: ShoppingCart },
    { id: 'transactions', label: 'Transactions', icon: Receipt },
    { id: 'reports', label: 'Reports', icon: BarChart3 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]">
      {/* Sidebar */}
      <aside className="no-print w-full lg:w-64 bg-[#F5EBD7]/45 border-b lg:border-b-0 lg:border-r border-[#E4DBC8] p-4 shrink-0">
        {user.role === 'super_admin' && stores.length > 0 && (
          <div className="mb-4 pb-4 border-b border-[#E4DBC8]">
            <label htmlFor="store-scope" className="block text-[11px] font-medium text-[#795548] mb-1.5">
              Active Store Scope
            </label>
            <select
              id="store-scope"
              value={selectedStoreId ?? ''}
              onChange={(e) => setSelectedStoreId(Number(e.target.value))}
              className="w-full px-2.5 py-2 text-xs font-medium bg-[#FFFDF8] border border-[#E4DBC8] rounded text-[#172B45] focus:outline-none focus:border-[#172B45]"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-[#172B45] text-[#FFFDF8]'
                  : 'text-[#292929] hover:bg-[#E4DBC8]/50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </aside>

      {/* Main Content */}
      <div className="flex-1 p-6 md:p-8 min-w-0">
        {loading && !summary && tab === 'overview' ? (
          <div className="py-16 text-center text-sm text-[#64615B]">Loading dashboard...</div>
        ) : null}

        {/* OVERVIEW */}
        {tab === 'overview' && summary && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#172B45]">
                Store Overview
              </h1>
              <p className="text-sm text-[#64615B] mt-1">
                Sales performance, QRIS settlement summary, and recent orders.
              </p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[#E4DBC8] py-6">
              <div>
                <p className="text-xs text-[#64615B]">Total Revenue</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {formatIDR(summary.totalRevenue)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Total Orders</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {summary.totalOrders}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Paid Transactions</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#1E6B43] tabular-nums">
                  {summary.paidTransactions}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Active Products</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {summary.totalProducts}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-8 border border-[#E4DBC8] rounded p-5 bg-[#FFFDF8]">
                <h2 className="font-display text-lg font-semibold text-[#172B45] mb-4">
                  14-Day Revenue Trend
                </h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={summary.salesSeries}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E4DBC8" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64615B' }} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64615B' }}
                        tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                      />
                      <Tooltip
                        formatter={(val) => [formatIDR(Number(val ?? 0)), 'Revenue']}
                        contentStyle={{
                          backgroundColor: '#FFFDF8',
                          borderColor: '#E4DBC8',
                          borderRadius: '4px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar dataKey="revenue" fill="#172B45" radius={[3, 3, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="lg:col-span-4 border border-[#E4DBC8] rounded p-5 bg-[#FFFDF8]">
                <h2 className="font-display text-lg font-semibold text-[#172B45] mb-4">
                  Best-Selling Goods
                </h2>
                {summary.topProducts.length === 0 ? (
                  <p className="text-sm text-[#64615B]">No paid product sales yet.</p>
                ) : (
                  <ul className="divide-y divide-[#E4DBC8]">
                    {summary.topProducts.map((tp) => (
                      <li key={tp.productName} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#292929] truncate">
                            {tp.productName}
                          </p>
                          <p className="text-xs text-[#64615B] font-mono tabular-nums">
                            {tp.unitsSold} units sold
                          </p>
                        </div>
                        <span className="text-xs font-mono font-semibold text-[#172B45] tabular-nums shrink-0">
                          {formatIDR(tp.revenue)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div>
              <h2 className="font-display text-xl font-semibold text-[#172B45] mb-3">
                Recent Orders
              </h2>
              <div className="overflow-x-auto border border-[#E4DBC8] rounded">
                <table className="w-full text-sm text-left">
                  <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Order</th>
                      <th className="px-4 py-3 font-semibold">Customer</th>
                      <th className="px-4 py-3 font-semibold">Payment</th>
                      <th className="px-4 py-3 font-semibold">Fulfillment</th>
                      <th className="px-4 py-3 font-semibold text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E4DBC8]">
                    {summary.recentOrders.map((o) => (
                      <tr key={o.id} className="hover:bg-[#F5EBD7]/25">
                        <td className="px-4 py-3 font-mono text-xs font-medium text-[#172B45]">
                          {o.orderNumber}
                        </td>
                        <td className="px-4 py-3 text-[#292929]">{o.customerName}</td>
                        <td className="px-4 py-3">
                          <StatusText value={o.paymentStatus} />
                        </td>
                        <td className="px-4 py-3">
                          <StatusText value={o.orderStatus} />
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                          {formatIDR(o.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* PRODUCTS CRUD */}
        {tab === 'products' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#172B45]">Products</h1>
                <p className="text-sm text-[#64615B]">Manage SKUs, pricing, inventory, and product photos.</p>
              </div>
              <button
                type="button"
                onClick={openNewProduct}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-medium rounded transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Product</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-4 py-3 font-semibold">SKU</th>
                    <th className="px-4 py-3 font-semibold">Category</th>
                    <th className="px-4 py-3 font-semibold text-right">Price</th>
                    <th className="px-4 py-3 font-semibold text-right">Stock</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {products.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-[#64615B]">
                        No products yet. Add your first heritage item.
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => (
                      <tr key={p.id} className="hover:bg-[#F5EBD7]/25">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <ProductImage
                              src={p.imageUrl}
                              alt={p.name}
                              className="w-11 h-11 object-cover rounded border border-[#E4DBC8] shrink-0"
                            />
                            <span className="font-medium text-[#172B45]">{p.name}</span>
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-[#64615B]">{p.sku}</td>
                        <td className="px-4 py-3 text-[#64615B]">{p.categoryName || '—'}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">
                          {formatIDR(p.price)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{p.stock}</td>
                        <td className="px-4 py-3">
                          <StatusText value={p.isActive ? 'active' : 'inactive'} />
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditProduct(p)}
                              className="p-1.5 text-[#172B45] hover:bg-[#F5EBD7] rounded"
                              aria-label={`Edit ${p.name}`}
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({ type: 'product', id: p.id, label: p.name })
                              }
                              className="p-1.5 text-[#A83232] hover:bg-[#A83232]/10 rounded"
                              aria-label={`Delete ${p.name}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* CATEGORIES CRUD */}
        {tab === 'categories' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#172B45]">Categories</h1>
                <p className="text-sm text-[#64615B]">Organize storefront collections and filter tabs.</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingCategory(null);
                  setCatForm({ name: '', description: '' });
                  setCategoryModalOpen(true);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-sm font-medium rounded transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Add Category</span>
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Name</th>
                    <th className="px-4 py-3 font-semibold">Slug</th>
                    <th className="px-4 py-3 font-semibold">Description</th>
                    <th className="px-4 py-3 font-semibold text-right">Products</th>
                    <th className="px-4 py-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {categories.map((c) => (
                    <tr key={c.id} className="hover:bg-[#F5EBD7]/25">
                      <td className="px-4 py-3 font-medium text-[#172B45]">{c.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64615B]">{c.slug}</td>
                      <td className="px-4 py-3 text-[#64615B]">{c.description || '—'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {c.productCount ?? 0}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCategory(c);
                              setCatForm({ name: c.name, description: c.description ?? '' });
                              setCategoryModalOpen(true);
                            }}
                            className="p-1.5 text-[#172B45] hover:bg-[#F5EBD7] rounded"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ type: 'category', id: c.id, label: c.name })
                            }
                            className="p-1.5 text-[#A83232] hover:bg-[#A83232]/10 rounded"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ORDERS */}
        {tab === 'orders' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#172B45]">Orders</h1>
              <p className="text-sm text-[#64615B]">Inspect buyer details, items, and update fulfillment status.</p>
            </div>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Order</th>
                    <th className="px-4 py-3 font-semibold">Buyer</th>
                    <th className="px-4 py-3 font-semibold">Payment</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Total</th>
                    <th className="px-4 py-3 font-semibold text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#F5EBD7]/25">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-[#172B45]">{o.orderNumber}</p>
                        <p className="text-[11px] text-[#64615B]">{formatDateTime(o.createdAt)}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#292929]">{o.customerName}</p>
                        <p className="font-mono text-xs text-[#64615B]">{o.customerWhatsapp}</p>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText value={o.paymentStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={o.orderStatus}
                          onChange={(e) =>
                            handleOrderStatusChange(o.id, e.target.value as OrderStatus)
                          }
                          aria-label={`Update status for ${o.orderNumber}`}
                          className="text-xs px-2 py-1 border border-[#E4DBC8] rounded bg-[#FFFDF8] text-[#172B45]"
                        >
                          <option value="new">New</option>
                          <option value="processing">Processing</option>
                          <option value="shipped">Shipped</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatIDR(o.totalAmount)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setActiveOrder(o)}
                          className="text-xs font-semibold text-[#172B45] hover:text-[#A83232] underline underline-offset-4"
                        >
                          View
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TRANSACTIONS */}
        {tab === 'transactions' && (
          <div className="space-y-6">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#172B45]">
                QRIS Transactions
              </h1>
              <p className="text-sm text-[#64615B]">Payment ledger verified by webhook signatures.</p>
            </div>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Transaction Ref</th>
                    <th className="px-4 py-3 font-semibold">Order</th>
                    <th className="px-4 py-3 font-semibold">Method</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F5EBD7]/25">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#172B45]">
                        {t.transactionRef}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#64615B]">
                        {t.orderNumber}
                      </td>
                      <td className="px-4 py-3 uppercase text-xs font-mono text-[#795548]">
                        {t.paymentMethod}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#64615B]">
                        {formatDateTime(t.paidAt ?? t.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText value={t.status} />
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatIDR(t.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* REPORTS */}
        {tab === 'reports' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#172B45]">
                  Sales Reports
                </h1>
                <p className="text-sm text-[#64615B]">Filter daily, monthly, or yearly sales and export to CSV or print PDF.</p>
              </div>
              <div className="no-print flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (!report) return;
                    downloadCsv(
                      `foundry-report-${report.period}-${report.from}-to-${report.to}.csv`,
                      ['Period', 'Total Orders', 'Paid Orders', 'Revenue (IDR)'],
                      report.rows.map((r) => [r.bucket, r.ordersCount, r.paidCount, r.revenue]),
                    );
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold border border-[#172B45] text-[#172B45] rounded hover:bg-[#172B45] hover:text-[#FFFDF8] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold bg-[#172B45] text-[#FFFDF8] rounded hover:bg-[#213B5E] transition-colors"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-end gap-4 pb-6 border-b border-[#E4DBC8]">
              <div>
                <label className="block text-xs text-[#64615B] mb-1">Granularity</label>
                <div className="inline-flex border border-[#E4DBC8] rounded overflow-hidden">
                  {(['daily', 'monthly', 'yearly'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setReportPeriod(p)}
                      className={`px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
                        reportPeriod === p
                          ? 'bg-[#172B45] text-[#FFFDF8]'
                          : 'bg-[#FFFDF8] text-[#292929] hover:bg-[#F5EBD7]/60'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="rep-from" className="block text-xs text-[#64615B] mb-1">From</label>
                <input
                  id="rep-from"
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#FFFDF8] border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label htmlFor="rep-to" className="block text-xs text-[#64615B] mb-1">To</label>
                <input
                  id="rep-to"
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className="px-3 py-1.5 text-xs bg-[#FFFDF8] border border-[#E4DBC8] rounded"
                />
              </div>
            </div>

            {report && (
              <>
                <div className="grid grid-cols-3 gap-4 border-b border-[#E4DBC8] pb-6">
                  <div>
                    <p className="text-xs text-[#64615B]">Total Revenue</p>
                    <p className="font-mono text-xl font-semibold text-[#172B45] tabular-nums">
                      {formatIDR(report.totalRevenue)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#64615B]">Total Orders</p>
                    <p className="font-mono text-xl font-semibold text-[#172B45] tabular-nums">
                      {report.totalOrders}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#64615B]">Paid Orders</p>
                    <p className="font-mono text-xl font-semibold text-[#1E6B43] tabular-nums">
                      {report.paidOrders}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto border border-[#E4DBC8] rounded">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Period</th>
                        <th className="px-4 py-3 font-semibold text-right">Orders</th>
                        <th className="px-4 py-3 font-semibold text-right">Paid</th>
                        <th className="px-4 py-3 font-semibold text-right">Revenue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E4DBC8]">
                      {report.rows.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-10 text-center text-[#64615B]">
                            No orders within selected date range.
                          </td>
                        </tr>
                      ) : (
                        report.rows.map((r) => (
                          <tr key={r.bucket}>
                            <td className="px-4 py-3 font-mono text-xs text-[#172B45]">{r.bucket}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{r.ordersCount}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{r.paidCount}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                              {formatIDR(r.revenue)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* SETTINGS */}
        {tab === 'settings' && settings && (
          <form onSubmit={handleSaveSettings} className="max-w-xl space-y-5">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#172B45]">Store Settings</h1>
              <p className="text-sm text-[#64615B]">Configure storefront details, shipping threshold, and QRIS merchant mode.</p>
            </div>
            <div>
              <label className="block text-sm font-medium text-[#172B45] mb-1">Store Display Name</label>
              <input
                type="text"
                required
                value={settings.siteName}
                onChange={(e) => setSettings({ ...settings, siteName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded bg-[#FFFDF8]"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-[#172B45] mb-1">Tagline</label>
              <input
                type="text"
                value={settings.tagline ?? ''}
                onChange={(e) => setSettings({ ...settings, tagline: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded bg-[#FFFDF8]"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#172B45] mb-1">QRIS Mode</label>
                <select
                  value={settings.qrisMode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      qrisMode: e.target.value === 'production' ? 'production' : 'sandbox',
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                >
                  <option value="sandbox">Sandbox</option>
                  <option value="production">Production</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-[#172B45] mb-1">Merchant ID</label>
                <input
                  type="text"
                  value={settings.merchantId ?? ''}
                  onChange={(e) => setSettings({ ...settings, merchantId: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-[#172B45] mb-1">Flat Shipping (IDR)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.shippingFlatRate}
                  onChange={(e) =>
                    setSettings({ ...settings, shippingFlatRate: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-[#172B45] mb-1">Free Shipping Min (IDR)</label>
                <input
                  type="number"
                  min={0}
                  value={settings.freeShippingMin}
                  onChange={(e) =>
                    setSettings({ ...settings, freeShippingMin: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                />
              </div>
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-sm font-semibold rounded transition-colors"
            >
              Save Settings
            </button>
          </form>
        )}
      </div>

      {/* Product CRUD Modal */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-xl w-full max-h-[90vh] overflow-y-auto p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-5">
              <h2 className="font-display text-2xl font-semibold text-[#172B45]">
                {editingProduct ? 'Edit Product' : 'Add Product'}
              </h2>
              <button type="button" onClick={() => setProductModalOpen(false)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Product Name</label>
                  <input
                    required
                    value={prodForm.name}
                    onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">SKU</label>
                  <input
                    required
                    value={prodForm.sku}
                    onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                    placeholder="FND-NEW-001"
                    className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Category</label>
                  <select
                    value={prodForm.categoryId}
                    onChange={(e) => setProdForm({ ...prodForm, categoryId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                  >
                    <option value="">Uncategorized</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Price (IDR)</label>
                  <input
                    required
                    type="number"
                    min={1000}
                    value={prodForm.price}
                    onChange={(e) => setProdForm({ ...prodForm, price: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Stock</label>
                  <input
                    required
                    type="number"
                    min={0}
                    value={prodForm.stock}
                    onChange={(e) => setProdForm({ ...prodForm, stock: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Material</label>
                <input
                  value={prodForm.material}
                  onChange={(e) => setProdForm({ ...prodForm, material: e.target.value })}
                  placeholder="e.g. 14oz Raw Selvedge Denim"
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={prodForm.description}
                  onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-[#172B45]">Product Photo</label>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-[#172B45] text-[#172B45] rounded cursor-pointer hover:bg-[#F5EBD7]/60">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{uploadingImage ? 'Uploading...' : 'Upload Image'}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => handleImageUpload(e.target.files?.[0])}
                    />
                  </label>
                  <input
                    type="text"
                    value={prodForm.imageUrl}
                    onChange={(e) => setProdForm({ ...prodForm, imageUrl: e.target.value })}
                    placeholder="Or paste image URL /path"
                    className="flex-1 px-3 py-2 text-xs font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-[#292929]">
                <input
                  type="checkbox"
                  checked={prodForm.isActive}
                  onChange={(e) => setProdForm({ ...prodForm, isActive: e.target.checked })}
                  className="accent-[#172B45]"
                />
                <span>Visible on storefront</span>
              </label>

              <div className="pt-3 flex justify-end gap-3 border-t border-[#E4DBC8]">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded hover:bg-[#213B5E]"
                >
                  Save Product
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Category Modal */}
      {categoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-md w-full p-6 shadow-2xl">
            <h2 className="font-display text-2xl font-semibold text-[#172B45] mb-4">
              {editingCategory ? 'Edit Category' : 'Add Category'}
            </h2>
            <form onSubmit={handleSaveCategory} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Category Name</label>
                <input
                  required
                  value={catForm.name}
                  onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={catForm.description}
                  onChange={(e) => setCatForm({ ...catForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCategoryModalOpen(false)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded"
                >
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Order Detail Modal */}
      {activeOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[#172B45]">
                  {activeOrder.orderNumber}
                </h2>
                <p className="text-xs text-[#64615B]">{formatDateTime(activeOrder.createdAt)}</p>
              </div>
              <button type="button" onClick={() => setActiveOrder(null)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <div className="text-sm border-y border-[#E4DBC8] py-3 space-y-1.5">
              <p><span className="text-[#64615B]">Buyer:</span> {activeOrder.customerName}</p>
              <p><span className="text-[#64615B]">WhatsApp:</span> <span className="font-mono">{activeOrder.customerWhatsapp}</span></p>
              <p><span className="text-[#64615B]">Address:</span> {activeOrder.shippingAddress}</p>
              <div className="flex items-center gap-4 pt-1">
                <StatusText value={activeOrder.paymentStatus} />
                <StatusText value={activeOrder.orderStatus} />
              </div>
            </div>
            <ul className="divide-y divide-[#E4DBC8] text-sm">
              {(activeOrder.items ?? []).map((it) => (
                <li key={it.id} className="py-2 flex justify-between gap-4">
                  <span>{it.productName} × {it.quantity}</span>
                  <span className="font-mono tabular-nums">{formatIDR(it.lineTotal)}</span>
                </li>
              ))}
            </ul>
            <div className="flex justify-between font-semibold text-[#172B45] pt-2 border-t border-[#E4DBC8]">
              <span>Total</span>
              <span className="font-mono tabular-nums">{formatIDR(activeOrder.totalAmount)}</span>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.type ?? 'item'}?`}
        description={`Are you sure you want to remove "${deleteTarget?.label ?? ''}"? This action cannot be undone from the catalog.`}
        confirmLabel="Delete"
        destructive
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
