import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart,
  CreditCard,
  LayoutDashboard,
  Package,
  Plus,
  ShoppingBag,
  Store,
  Users,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart as ReBarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActivityLog,
  DashboardSummary,
  OrderRecord,
  PaymentRecord,
  Product,
  StoreInfo,
} from '../../types/domain.ts';
import { authFetch } from '../../lib/auth.ts';
import { formatDateTime, formatIDR } from '../../lib/format.ts';
import { StatusText } from '../ui/StatusText.tsx';

type AdminTab = 'overview' | 'stores' | 'users' | 'products' | 'orders' | 'payments' | 'logs';

interface AdminUserRow {
  id: number;
  uid: string;
  username: string | null;
  name: string;
  email: string;
  role: 'super_admin' | 'store_owner';
  isActive: boolean;
  hasPassword?: boolean;
  createdAt: string;
}

export function AdminDashboard({
  onStoresChanged,
  onToast,
}: {
  onStoresChanged: () => void;
  onToast: (type: 'success' | 'error', msg: string) => void;
}) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);

  const [storeModalOpen, setStoreModalOpen] = useState(false);
  const [storeForm, setStoreForm] = useState({
    name: '',
    description: '',
    phone: '',
    address: '',
    ownerName: '',
    ownerEmail: '',
    ownerUsername: '',
    ownerPassword: '',
  });

  const [userModalOpen, setUserModalOpen] = useState(false);
  const [userForm, setUserForm] = useState({
    name: '',
    username: '',
    email: '',
    password: '',
    role: 'store_owner' as 'super_admin' | 'store_owner',
  });

  const [resetTarget, setResetTarget] = useState<AdminUserRow | null>(null);
  const [resetUsername, setResetUsername] = useState('');
  const [resetPassword, setResetPassword] = useState('');

  const loadData = useCallback(async () => {
    try {
      if (tab === 'overview') {
        const res = await authFetch('/api/admin/summary');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load summary.');
        setSummary(data);
      } else if (tab === 'stores') {
        const res = await authFetch('/api/admin/stores');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load stores.');
        setStores(data.stores ?? []);
      } else if (tab === 'users') {
        const res = await authFetch('/api/admin/users');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load users.');
        setUsers(data.users ?? []);
      } else if (tab === 'products') {
        const res = await authFetch('/api/admin/products');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load products.');
        setProducts(data.products ?? []);
      } else if (tab === 'orders') {
        const res = await authFetch('/api/admin/orders');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load orders.');
        setOrders(data.orders ?? []);
      } else if (tab === 'payments') {
        const res = await authFetch('/api/admin/payments');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load payments.');
        setPayments(data.payments ?? []);
      } else if (tab === 'logs') {
        const res = await authFetch('/api/admin/activity-logs');
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load activity logs.');
        setLogs(data.logs ?? []);
      }
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to load admin data.');
    }
  }, [tab, onToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  async function handleCreateStore(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/admin/stores', {
        method: 'POST',
        body: JSON.stringify(storeForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to create store.');
      setStoreModalOpen(false);
      setStoreForm({
        name: '',
        description: '',
        phone: '',
        address: '',
        ownerName: '',
        ownerEmail: '',
        ownerUsername: '',
        ownerPassword: '',
      });
      onToast('success', `Store "${data.store.name}" created.`);
      onStoresChanged();
      loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Failed to create store.');
    }
  }

  async function handleToggleStore(storeId: number) {
    try {
      const res = await authFetch(`/api/admin/stores/${storeId}/toggle`, { method: 'PATCH' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to toggle store.');
      onToast('success', `${data.store.name} is now ${data.store.isActive ? 'active' : 'inactive'}.`);
      onStoresChanged();
      loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Toggle failed.');
    }
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await authFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal membuat user.');
      setUserModalOpen(false);
      setUserForm({ name: '', username: '', email: '', password: '', role: 'store_owner' });
      onToast('success', `User "${data.user.username}" created.`);
      loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Gagal membuat user.');
    }
  }

  async function handleResetUserCreds(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      const payload: { username?: string; password?: string } = {};
      if (resetUsername.trim()) payload.username = resetUsername.trim().toLowerCase();
      if (resetPassword) payload.password = resetPassword;
      if (!payload.username && !payload.password) {
        onToast('error', 'Masukkan username atau password baru.');
        return;
      }
      const res = await authFetch(`/api/admin/users/${resetTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      setResetTarget(null);
      setResetUsername('');
      setResetPassword('');
      onToast('success', 'Credentials updated.');
      loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'Update failed.');
    }
  }

  async function handleUpdateUser(
    id: number,
    patch: { role?: 'super_admin' | 'store_owner'; isActive?: boolean },
  ) {
    try {
      const res = await authFetch(`/api/admin/users/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Update failed.');
      onToast('success', 'User updated.');
      loadData();
    } catch (err) {
      onToast('error', err instanceof Error ? err.message : 'User update failed.');
    }
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'stores', label: 'Stores', icon: Store },
    { id: 'users', label: 'Users & RBAC', icon: Users },
    { id: 'products', label: 'All Products', icon: Package },
    { id: 'orders', label: 'All Orders', icon: ShoppingBag },
    { id: 'payments', label: 'Payments', icon: CreditCard },
    { id: 'logs', label: 'Activity Logs', icon: Activity },
  ];

  return (
    <div className="flex flex-col lg:flex-row min-h-[calc(100vh-4rem)]">
      <aside className="w-full lg:w-64 bg-[#172B45] text-[#F5EBD7] p-4 shrink-0">
        <p className="px-3 pb-3 mb-2 text-[11px] font-medium tracking-wider text-[#F5EBD7]/65 border-b border-[#F5EBD7]/15">
          Super Admin Console
        </p>
        <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                tab === id
                  ? 'bg-[#A83232] text-[#FFFDF8]'
                  : 'text-[#F5EBD7]/85 hover:bg-[#FFFDF8]/10'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </aside>

      <div className="flex-1 p-6 md:p-8 min-w-0">
        {tab === 'overview' && summary && (
          <div className="space-y-8">
            <div>
              <h1 className="font-display text-3xl font-semibold text-[#172B45]">
                Platform Overview
              </h1>
              <p className="text-sm text-[#64615B]">Consolidated metrics across every active merchant store.</p>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[#E4DBC8] py-6">
              <div>
                <p className="text-xs text-[#64615B]">Platform Revenue</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {formatIDR(summary.totalRevenue)}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Active Stores</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {summary.activeStores} / {summary.totalStores}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Total Products</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#172B45] tabular-nums">
                  {summary.totalProducts}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#64615B]">Paid Transactions</p>
                <p className="mt-1 font-mono text-xl md:text-2xl font-semibold text-[#1E6B43] tabular-nums">
                  {summary.paidTransactions}
                </p>
              </div>
            </div>

            <div className="border border-[#E4DBC8] rounded p-5 bg-[#FFFDF8]">
              <div className="flex items-center gap-2 mb-4">
                <BarChart className="w-4 h-4 text-[#172B45]" />
                <h2 className="font-display text-lg font-semibold text-[#172B45]">
                  14-Day Platform Revenue
                </h2>
              </div>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ReBarChart data={summary.salesSeries}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E4DBC8" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#64615B' }} />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#64615B' }}
                      tickFormatter={(v) => `${Math.round(v / 1000)}k`}
                    />
                    <Tooltip formatter={(val) => [formatIDR(Number(val ?? 0)), 'Revenue']} />
                    <Bar dataKey="revenue" fill="#A83232" radius={[3, 3, 0, 0]} />
                  </ReBarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {tab === 'stores' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#172B45]">Stores</h1>
                <p className="text-sm text-[#64615B]">Create store accounts and activate or deactivate merchants.</p>
              </div>
              <button
                type="button"
                onClick={() => setStoreModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-medium rounded"
              >
                <Plus className="w-4 h-4" />
                <span>Add Store</span>
              </button>
            </div>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Store</th>
                    <th className="px-4 py-3 font-semibold">Owner</th>
                    <th className="px-4 py-3 font-semibold text-right">Products</th>
                    <th className="px-4 py-3 font-semibold text-right">Revenue</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {stores.map((s) => (
                    <tr key={s.id} className="hover:bg-[#F5EBD7]/25">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#172B45]">{s.name}</p>
                        <p className="text-xs text-[#64615B] font-mono">{s.slug}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[#292929]">{s.ownerName || 'Unassigned'}</p>
                        <p className="text-xs text-[#64615B]">{s.ownerEmail || '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{s.productCount ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-medium">
                        {formatIDR(s.revenue ?? 0)}
                      </td>
                      <td className="px-4 py-3">
                        <StatusText value={s.isActive ? 'active' : 'inactive'} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleToggleStore(s.id)}
                          className={`text-xs font-semibold underline underline-offset-4 ${
                            s.isActive ? 'text-[#A83232]' : 'text-[#1E6B43]'
                          }`}
                        >
                          {s.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'users' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-3xl font-semibold text-[#172B45]">Users &amp; RBAC</h1>
                <p className="text-sm text-[#64615B]">Manage Super Admin and Store Owner accounts with username and password.</p>
              </div>
              <button
                type="button"
                onClick={() => setUserModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-medium rounded"
              >
                <Plus className="w-4 h-4" />
                <span>Add User</span>
              </button>
            </div>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">User</th>
                    <th className="px-4 py-3 font-semibold">Username</th>
                    <th className="px-4 py-3 font-semibold">Role</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {users.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <p className="font-medium text-[#172B45]">{u.name}</p>
                        <p className="text-xs text-[#64615B]">{u.email}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#292929]">
                        {u.username || 'Not set'}
                      </td>
                      <td className="px-4 py-3">
                        <select
                          value={u.role}
                          onChange={(e) =>
                            handleUpdateUser(u.id, {
                              role: e.target.value as 'super_admin' | 'store_owner',
                            })
                          }
                          className="text-xs px-2 py-1 border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                        >
                          <option value="store_owner">Store Owner</option>
                          <option value="super_admin">Super Admin</option>
                        </select>
                      </td>
                      <td className="px-4 py-3">
                        <StatusText value={u.isActive ? 'active' : 'inactive'} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetUsername(u.username ?? '');
                              setResetPassword('');
                            }}
                            className="text-xs font-semibold text-[#795548] hover:text-[#172B45] underline underline-offset-4"
                          >
                            Set Password
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                            className="text-xs font-semibold text-[#172B45] underline underline-offset-4"
                          >
                            {u.isActive ? 'Suspend' : 'Restore'}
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

        {tab === 'products' && (
          <div className="space-y-6">
            <h1 className="font-display text-3xl font-semibold text-[#172B45]">All Products</h1>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Product</th>
                    <th className="px-4 py-3 font-semibold">Store</th>
                    <th className="px-4 py-3 font-semibold">SKU</th>
                    <th className="px-4 py-3 font-semibold text-right">Price</th>
                    <th className="px-4 py-3 font-semibold text-right">Stock</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {products.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-medium text-[#172B45]">{p.name}</td>
                      <td className="px-4 py-3 text-[#64615B]">{p.storeName}</td>
                      <td className="px-4 py-3 font-mono text-xs">{p.sku}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatIDR(p.price)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{p.stock}</td>
                      <td className="px-4 py-3"><StatusText value={p.isActive ? 'active' : 'inactive'} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'orders' && (
          <div className="space-y-6">
            <h1 className="font-display text-3xl font-semibold text-[#172B45]">All Orders</h1>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Order</th>
                    <th className="px-4 py-3 font-semibold">Store</th>
                    <th className="px-4 py-3 font-semibold">Buyer</th>
                    <th className="px-4 py-3 font-semibold">Payment</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {orders.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#172B45]">{o.orderNumber}</td>
                      <td className="px-4 py-3 text-[#64615B]">{o.storeName}</td>
                      <td className="px-4 py-3">{o.customerName}</td>
                      <td className="px-4 py-3"><StatusText value={o.paymentStatus} /></td>
                      <td className="px-4 py-3"><StatusText value={o.orderStatus} /></td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatIDR(o.totalAmount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'payments' && (
          <div className="space-y-6">
            <h1 className="font-display text-3xl font-semibold text-[#172B45]">Payment Monitoring</h1>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Transaction Ref</th>
                    <th className="px-4 py-3 font-semibold">Store</th>
                    <th className="px-4 py-3 font-semibold">Provider</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#172B45]">{p.transactionRef}</td>
                      <td className="px-4 py-3 text-[#64615B]">{p.storeName}</td>
                      <td className="px-4 py-3 font-mono text-xs text-[#795548]">{p.provider}</td>
                      <td className="px-4 py-3"><StatusText value={p.status} /></td>
                      <td className="px-4 py-3 text-xs text-[#64615B]">{formatDateTime(p.paidAt ?? p.createdAt)}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatIDR(p.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === 'logs' && (
          <div className="space-y-6">
            <h1 className="font-display text-3xl font-semibold text-[#172B45]">Activity Logs</h1>
            <div className="overflow-x-auto border border-[#E4DBC8] rounded">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F5EBD7]/60 text-xs text-[#795548] border-b border-[#E4DBC8]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Timestamp</th>
                    <th className="px-4 py-3 font-semibold">Actor</th>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-4 py-3 font-semibold">Entity</th>
                    <th className="px-4 py-3 font-semibold">Store</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E4DBC8]">
                  {logs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-3 text-xs font-mono text-[#64615B] whitespace-nowrap">
                        {formatDateTime(l.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#292929]">{l.actorEmail}</td>
                      <td className="px-4 py-3 font-mono text-xs font-medium text-[#172B45]">{l.action}</td>
                      <td className="px-4 py-3 text-xs text-[#64615B]">
                        {l.entityType} {l.entityId ? `· ${l.entityId}` : ''}
                      </td>
                      <td className="px-4 py-3 text-xs text-[#64615B]">{l.storeName || 'Platform'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {storeModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-lg w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold text-[#172B45]">Create Store</h2>
              <button type="button" onClick={() => setStoreModalOpen(false)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <form onSubmit={handleCreateStore} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Store Name</label>
                <input
                  required
                  value={storeForm.name}
                  onChange={(e) => setStoreForm({ ...storeForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Owner Name</label>
                  <input
                    value={storeForm.ownerName}
                    onChange={(e) => setStoreForm({ ...storeForm, ownerName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Owner Email</label>
                  <input
                    type="email"
                    value={storeForm.ownerEmail}
                    onChange={(e) => setStoreForm({ ...storeForm, ownerEmail: e.target.value })}
                    placeholder="owner@store.com"
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Owner Username</label>
                  <input
                    value={storeForm.ownerUsername}
                    onChange={(e) => setStoreForm({ ...storeForm, ownerUsername: e.target.value })}
                    placeholder="owner_toko"
                    className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Owner Password</label>
                  <input
                    type="password"
                    value={storeForm.ownerPassword}
                    onChange={(e) => setStoreForm({ ...storeForm, ownerPassword: e.target.value })}
                    placeholder="Min. 6 karakter"
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Phone</label>
                <input
                  value={storeForm.phone}
                  onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Address</label>
                <input
                  value={storeForm.address}
                  onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Description</label>
                <textarea
                  rows={2}
                  value={storeForm.description}
                  onChange={(e) => setStoreForm({ ...storeForm, description: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStoreModalOpen(false)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded"
                >
                  Create Store
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {userModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold text-[#172B45]">Add User</h2>
              <button type="button" onClick={() => setUserModalOpen(false)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <form onSubmit={handleCreateUser} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Full Name</label>
                <input
                  required
                  value={userForm.name}
                  onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Username</label>
                  <input
                    required
                    value={userForm.username}
                    onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
                    placeholder="budi_store"
                    className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#172B45] mb-1">Role</label>
                  <select
                    value={userForm.role}
                    onChange={(e) =>
                      setUserForm({
                        ...userForm,
                        role: e.target.value as 'super_admin' | 'store_owner',
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded bg-[#FFFDF8]"
                  >
                    <option value="store_owner">Store Owner</option>
                    <option value="super_admin">Super Admin</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Email (Optional)</label>
                <input
                  type="email"
                  value={userForm.email}
                  onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                  placeholder="user@store.com"
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Password</label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={userForm.password}
                  onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                  placeholder="Min. 6 karakter"
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setUserModalOpen(false)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded"
                >
                  Create User
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold text-[#172B45]">
                Set Login Credentials
              </h2>
              <button type="button" onClick={() => setResetTarget(null)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <p className="text-xs text-[#64615B] mb-4">
              Updating credentials for <span className="font-medium text-[#172B45]">{resetTarget.name}</span>.
            </p>
            <form onSubmit={handleResetUserCreds} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">Username</label>
                <input
                  value={resetUsername}
                  onChange={(e) => setResetUsername(e.target.value)}
                  placeholder="username"
                  className="w-full px-3 py-2 text-sm font-mono border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">New Password</label>
                <input
                  type="password"
                  minLength={6}
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                  placeholder="Min. 6 karakter (kosongkan jika tidak ubah)"
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded"
                >
                  Save Credentials
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
