/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Shield,
  Store as StoreIcon,
  X,
} from 'lucide-react';
import type {
  AuthUserProfile,
  CartItem,
  Category,
  Product,
  StoreInfo,
} from './types/domain.ts';
import {
  changeOwnPassword,
  fetchAuthStatus,
  loginWithPassword,
  logoutSession,
  setupInitialAdmin,
} from './lib/auth.ts';
import { StorefrontView } from './components/storefront/StorefrontView.tsx';
import { StoreDashboard } from './components/store/StoreDashboard.tsx';
import { AdminDashboard } from './components/admin/AdminDashboard.tsx';
import { ToastContainer, type ToastMessage } from './components/ui/Toast.tsx';

type AppMode = 'storefront' | 'dashboard';
type DashboardWorkspace = 'store' | 'admin';

const CART_STORAGE_KEY = 'foundry_mercantile_cart_v1';

export default function App() {
  const [mode, setMode] = useState<AppMode>('storefront');
  const [workspace, setWorkspace] = useState<DashboardWorkspace>('admin');

  // Public catalog state
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [stores, setStores] = useState<StoreInfo[]>([]);
  const [shippingFlatRate, setShippingFlatRate] = useState(25000);
  const [freeShippingMin, setFreeShippingMin] = useState(1500000);
  const [sandboxMode, setSandboxMode] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  // Guest cart persisted locally
  const [cart, setCart] = useState<CartItem[]>(() => {
    try {
      const saved = window.localStorage.getItem(CART_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Ignore storage quota issues
    }
  }, [cart]);

  // Auth state (in-memory Bearer session, zero Google dependency)
  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [authStatusLoading, setAuthStatusLoading] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);

  // Login form
  const [loginUsername, setLoginUsername] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // First-run setup form
  const [setupName, setSetupName] = useState('Administrator');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');

  // Change password modal
  const [changePwOpen, setChangePwOpen] = useState(false);
  const [currPw, setCurrPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confirmNewPw, setConfirmNewPw] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const pushToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
  }, []);
  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const loadCatalog = useCallback(async () => {
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const res = await fetch('/api/storefront/catalog');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load catalog.');
      setProducts(data.products ?? []);
      setCategories(data.categories ?? []);
      setStores(data.stores ?? []);
      setSandboxMode(Boolean(data.sandboxMode));
      if (data.settings) {
        setShippingFlatRate(Number(data.settings.shippingFlatRate ?? 25000));
        setFreeShippingMin(Number(data.settings.freeShippingMin ?? 1500000));
      }
    } catch (err) {
      setCatalogError(err instanceof Error ? err.message : 'Unable to load storefront.');
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  const checkAuthStatus = useCallback(async () => {
    setAuthStatusLoading(true);
    setAuthError(null);
    try {
      const status = await fetchAuthStatus();
      setSetupRequired(status.setupRequired);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal memeriksa status login.');
    } finally {
      setAuthStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'dashboard' && !profile) {
      checkAuthStatus();
    }
  }, [mode, profile, checkAuthStatus]);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      const { user } = await loginWithPassword(loginUsername, loginPassword);
      setProfile(user);
      setWorkspace(user.role === 'super_admin' ? 'admin' : 'store');
      setLoginPassword('');
      pushToast('success', `Selamat datang, ${user.name}.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Login gagal.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleSetupSubmit(e: FormEvent) {
    e.preventDefault();
    setAuthError(null);
    if (setupPassword.length < 6) {
      setAuthError('Password minimal 6 karakter.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setAuthError('Konfirmasi password tidak cocok.');
      return;
    }

    setAuthSubmitting(true);
    try {
      const { user } = await setupInitialAdmin({
        name: setupName,
        username: setupUsername,
        password: setupPassword,
      });
      setProfile(user);
      setSetupRequired(false);
      setWorkspace('admin');
      setSetupPassword('');
      setSetupConfirmPassword('');
      pushToast('success', `Akun admin "${user.username}" berhasil dibuat.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal membuat akun admin.');
    } finally {
      setAuthSubmitting(false);
    }
  }

  async function handleSignOut() {
    await logoutSession();
    setProfile(null);
    setMode('storefront');
    pushToast('info', 'Anda telah keluar.');
  }

  async function handleChangePassword(e: FormEvent) {
    e.preventDefault();
    if (newPw.length < 6) {
      pushToast('error', 'Password baru minimal 6 karakter.');
      return;
    }
    if (newPw !== confirmNewPw) {
      pushToast('error', 'Konfirmasi password baru tidak cocok.');
      return;
    }
    setSavingPw(true);
    try {
      await changeOwnPassword(currPw, newPw);
      setChangePwOpen(false);
      setCurrPw('');
      setNewPw('');
      setConfirmNewPw('');
      pushToast('success', 'Password berhasil diperbarui.');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mengganti password.');
    } finally {
      setSavingPw(false);
    }
  }

  function handleAddToCart(product: Product, qty = 1) {
    setCart((prev) => {
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        const nextQty = Math.min(product.stock, existing.quantity + qty);
        return prev.map((i) => (i.product.id === product.id ? { ...i, quantity: nextQty } : i));
      }
      return [...prev, { product, quantity: Math.min(product.stock, qty) }];
    });
    pushToast('success', `${product.name} added to bag.`);
  }

  function handleUpdateCartQty(productId: number, qty: number) {
    if (qty <= 0) {
      setCart((prev) => prev.filter((i) => i.product.id !== productId));
      return;
    }
    setCart((prev) =>
      prev.map((i) => (i.product.id === productId ? { ...i, quantity: qty } : i)),
    );
  }

  function handleRemoveCartItem(productId: number) {
    setCart((prev) => prev.filter((i) => i.product.id !== productId));
  }

  if (mode === 'storefront') {
    return (
      <>
        <StorefrontView
          products={products}
          categories={categories}
          stores={stores}
          loading={catalogLoading}
          error={catalogError}
          shippingFlatRate={shippingFlatRate}
          freeShippingMin={freeShippingMin}
          cart={cart}
          sandboxMode={sandboxMode}
          onAddToCart={handleAddToCart}
          onUpdateCartQty={handleUpdateCartQty}
          onRemoveCartItem={handleRemoveCartItem}
          onClearCart={() => setCart([])}
          onOpenDashboard={() => setMode('dashboard')}
          onRetryCatalog={loadCatalog}
          onToast={pushToast}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  // Dashboard Login / First-Run Setup Gate
  if (!profile) {
    return (
      <div className="min-h-screen bg-[#F5EBD7]/45 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#FFFDF8] border border-[#E4DBC8] rounded-md p-8 shadow-lg">
          <div className="text-center mb-6">
            <p className="font-display text-3xl font-bold text-[#172B45]">
              The Foundry &amp; Co.
            </p>
            <p className="mt-1.5 text-sm text-[#64615B]">
              {setupRequired
                ? 'Buat username dan password admin pertama untuk mengaktifkan dashboard.'
                : 'Masuk dengan username dan password Admin atau Pemilik Toko.'}
            </p>
          </div>

          {authError && (
            <div className="mb-4 px-3.5 py-2.5 text-xs text-[#A83232] bg-[#A83232]/5 border border-[#A83232]/30 rounded">
              {authError}
            </div>
          )}

          {authStatusLoading ? (
            <div className="py-8 text-center text-sm text-[#64615B]">Memeriksa status akun...</div>
          ) : setupRequired ? (
            <form onSubmit={handleSetupSubmit} className="space-y-4">
              <div>
                <label htmlFor="setup-name" className="block text-xs font-medium text-[#172B45] mb-1">
                  Nama Lengkap
                </label>
                <input
                  id="setup-name"
                  type="text"
                  required
                  value={setupName}
                  onChange={(e) => setSetupName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                />
              </div>
              <div>
                <label htmlFor="setup-user" className="block text-xs font-medium text-[#172B45] mb-1">
                  Username Admin
                </label>
                <input
                  id="setup-user"
                  type="text"
                  required
                  autoComplete="username"
                  value={setupUsername}
                  onChange={(e) => setSetupUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                />
              </div>
              <div>
                <label htmlFor="setup-pw" className="block text-xs font-medium text-[#172B45] mb-1">
                  Password Baru
                </label>
                <div className="relative">
                  <input
                    id="setup-pw"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    autoComplete="new-password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64615B] hover:text-[#172B45]"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <div>
                <label htmlFor="setup-pw2" className="block text-xs font-medium text-[#172B45] mb-1">
                  Konfirmasi Password
                </label>
                <input
                  id="setup-pw2"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={setupConfirmPassword}
                  onChange={(e) => setSetupConfirmPassword(e.target.value)}
                  placeholder="Ulangi password"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                />
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-3 px-4 bg-[#A83232] hover:bg-[#8C2828] text-[#FFFDF8] text-sm font-semibold rounded transition-colors disabled:opacity-50"
              >
                {authSubmitting ? 'Menyimpan...' : 'Buat Akun Admin & Masuk'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-user" className="block text-xs font-medium text-[#172B45] mb-1">
                  Username
                </label>
                <input
                  id="login-user"
                  type="text"
                  required
                  autoComplete="username"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full px-3.5 py-2.5 text-sm font-mono bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                />
              </div>
              <div>
                <label htmlFor="login-pw" className="block text-xs font-medium text-[#172B45] mb-1">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-pw"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Masukkan password"
                    className="w-full px-3.5 py-2.5 pr-10 text-sm bg-[#FFFDF8] border border-[#E4DBC8] rounded focus:outline-none focus:border-[#172B45]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64615B] hover:text-[#172B45]"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={authSubmitting}
                className="w-full py-3 px-4 bg-[#172B45] hover:bg-[#213B5E] text-[#FFFDF8] text-sm font-semibold rounded transition-colors disabled:opacity-50"
              >
                {authSubmitting ? 'Memeriksa...' : 'Masuk ke Dashboard'}
              </button>
            </form>
          )}

          <div className="mt-6 text-center">
            <button
              type="button"
              onClick={() => setMode('storefront')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#795548] hover:text-[#172B45]"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Kembali ke Toko Publik</span>
            </button>
          </div>
        </div>
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF8]">
      {/* Dashboard Top Bar */}
      <header className="no-print sticky top-0 z-40 h-16 bg-[#FFFDF8] border-b border-[#E4DBC8] px-6 flex items-center justify-between gap-6">
        <div className="flex items-center gap-6 min-w-0">
          <button
            type="button"
            onClick={() => {
              setMode('storefront');
              loadCatalog();
            }}
            className="font-display text-xl font-bold text-[#172B45] whitespace-nowrap shrink-0"
          >
            The Foundry &amp; Co.
          </button>

          <div className="hidden sm:flex items-center gap-1 p-1 bg-[#F5EBD7]/70 rounded">
            <button
              type="button"
              onClick={() => setWorkspace('store')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                workspace === 'store'
                  ? 'bg-[#FFFDF8] text-[#172B45] shadow-xs'
                  : 'text-[#64615B] hover:text-[#172B45]'
              }`}
            >
              <StoreIcon className="w-3.5 h-3.5" />
              <span>Store Dashboard</span>
            </button>
            {profile.role === 'super_admin' && (
              <button
                type="button"
                onClick={() => setWorkspace('admin')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded transition-colors whitespace-nowrap ${
                  workspace === 'admin'
                    ? 'bg-[#FFFDF8] text-[#172B45] shadow-xs'
                    : 'text-[#64615B] hover:text-[#172B45]'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>Admin Console</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              setMode('storefront');
              loadCatalog();
            }}
            className="text-xs font-medium text-[#64615B] hover:text-[#172B45] whitespace-nowrap"
          >
            View Storefront
          </button>
          <span className="hidden md:inline text-xs font-mono text-[#795548] truncate max-w-[140px]">
            {profile.username || profile.name}
          </span>
          <button
            type="button"
            onClick={() => setChangePwOpen(true)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-[#E4DBC8] text-[#292929] hover:border-[#172B45] rounded transition-colors whitespace-nowrap"
            title="Ganti Password"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Password</span>
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#E4DBC8] text-[#292929] hover:border-[#A83232] hover:text-[#A83232] rounded transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1">
        {workspace === 'admin' && profile.role === 'super_admin' ? (
          <AdminDashboard onStoresChanged={loadCatalog} onToast={pushToast} />
        ) : (
          <StoreDashboard user={profile} stores={stores} onToast={pushToast} />
        )}
      </main>

      {changePwOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#172B45]/50 p-4">
          <div className="bg-[#FFFDF8] border border-[#E4DBC8] rounded-md max-w-md w-full p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-display text-2xl font-semibold text-[#172B45]">
                Ganti Password
              </h2>
              <button type="button" onClick={() => setChangePwOpen(false)}>
                <X className="w-5 h-5 text-[#64615B]" />
              </button>
            </div>
            <form onSubmit={handleChangePassword} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">
                  Password Lama
                </label>
                <input
                  required
                  type="password"
                  value={currPw}
                  onChange={(e) => setCurrPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">
                  Password Baru
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#172B45] mb-1">
                  Konfirmasi Password Baru
                </label>
                <input
                  required
                  type="password"
                  minLength={6}
                  value={confirmNewPw}
                  onChange={(e) => setConfirmNewPw(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-[#E4DBC8] rounded"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setChangePwOpen(false)}
                  className="px-4 py-2 text-sm border border-[#E4DBC8] rounded"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingPw}
                  className="px-5 py-2 text-sm font-semibold bg-[#172B45] text-[#FFFDF8] rounded disabled:opacity-50"
                >
                  {savingPw ? 'Saving...' : 'Update Password'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
