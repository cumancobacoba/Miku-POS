import React, { useCallback, useEffect, useState } from 'react';
import {
  Flame,
  LayoutDashboard,
  MonitorSmartphone,
  UtensilsCrossed,
  Receipt,
  Package,
  Truck,
  Wallet,
  FileBarChart2,
  Settings,
  LogOut,
  Menu,
  X,
  CheckCircle2,
  AlertCircle,
  Clock,
  Power,
  Cloud,
  WifiOff,
  RefreshCw,
  Download,
} from 'lucide-react';
import { api, getToken, setToken } from './lib/api';
import { setOfflineSessionUser } from './lib/authStorage';
import {
  ensureOfflineDb,
  getSyncState,
  subscribeSyncState,
  syncOfflineDatabase,
  SyncStatusState,
} from './lib/offlineDb';
import { Order, SettingsMap, Shift, User } from './types';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { PosPage } from './pages/PosPage';
import { TablesPage } from './pages/TablesPage';
import { OrdersPage } from './pages/OrdersPage';
import { CatalogPage } from './pages/CatalogPage';
import { PurchasingPage } from './pages/PurchasingPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ShiftModal } from './components/ShiftModal';

const DEFAULT_SETTINGS: SettingsMap = {
  restaurant_name: 'MIKU — Mie Pedas',
  restaurant_tagline: 'Pedasnya Bikin Nagih',
  address: 'Jl. Kemang Raya No. 88, Jakarta Selatan',
  phone: '0812-8899-2026',
  receipt_footer: 'Terima kasih sudah kepedasan bersama Miku!',
  tax_percent: '10',
  service_percent: '0',
  qris_merchant_name: 'MIKU MIE PEDAS',
  qris_nmid: 'ID1026008812345',
  system_open: 'true',
};

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [booting, setBooting] = useState(true);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [settings, setSettings] = useState<SettingsMap>(DEFAULT_SETTINGS);
  const [currentShift, setCurrentShift] = useState<Shift | null>(null);
  const [showShiftModal, setShowShiftModal] = useState(false);

  // Handoff state from Tables/Orders -> POS
  const [posInitialOrder, setPosInitialOrder] = useState<Order | null>(null);
  const [posInitialTableId, setPosInitialTableId] = useState<number | null>(null);

  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const [togglingWeb, setTogglingWeb] = useState(false);
  const [syncState, setSyncState] = useState<SyncStatusState>(() => getSyncState());
  const [installPrompt, setInstallPrompt] = useState<any>(null);

  const notify = useCallback((msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 3500);
  }, []);

  const loadSessionContext = useCallback(async () => {
    const [setRes, shiftRes] = await Promise.all([
      api<{ settings: SettingsMap }>('/auth/settings'),
      api<{ shift: Shift | null }>('/auth/shifts/current'),
    ]);
    setSettings({ ...DEFAULT_SETTINGS, ...setRes.settings });
    setCurrentShift(shiftRes.shift);
  }, []);

  useEffect(() => {
    const unsub = subscribeSyncState(setSyncState);
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onAppInstalled = () => setInstallPrompt(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      unsub();
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setBooting(false);
      return;
    }
    api<{ user: User }>('/auth/me')
      .then(async (res) => {
        setUser(res.user);
        setOfflineSessionUser(res.user);
        await loadSessionContext();
        ensureOfflineDb().then((db) => {
          if (db && navigator.onLine && !token.startsWith('offline.')) {
            syncOfflineDatabase().catch(() => {});
          }
        });
      })
      .catch(() => {
        setToken(null);
        setOfflineSessionUser(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [loadSessionContext]);

  const handleLogin = async (loggedUser: User) => {
    setUser(loggedUser);
    setOfflineSessionUser(loggedUser);
    await loadSessionContext();
    setActiveTab(loggedUser.role === 'kasir' ? 'pos' : 'dashboard');
    notify(`Selamat datang, ${loggedUser.name}!`, 'success');
    ensureOfflineDb().then((db) => {
      if (db && navigator.onLine) {
        syncOfflineDatabase().catch(() => {});
      }
    });
  };

  const handleLogout = useCallback(() => {
    sessionStorage.removeItem('miku_pos_cart');
    setToken(null);
    setOfflineSessionUser(null);
    setUser(null);
    setActiveTab('dashboard');
  }, []);

  useEffect(() => {
    const onSystemClosed = (ev: Event) => {
      const detail = (ev as CustomEvent<string>).detail;
      handleLogout();
      notify(detail || 'Web kasir ditutup oleh Owner.', 'error');
    };
    const onSyncDone = () => {
      notify('Kembali online! Data offline berhasil disinkronkan ke Turso.', 'success');
    };
    window.addEventListener('miku:system-closed', onSystemClosed);
    window.addEventListener('miku:sync-completed', onSyncDone);
    return () => {
      window.removeEventListener('miku:system-closed', onSystemClosed);
      window.removeEventListener('miku:sync-completed', onSyncDone);
    };
  }, [handleLogout, notify]);

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const choice = await installPrompt.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') {
      setInstallPrompt(null);
      notify('Miku POS berhasil di-install sebagai aplikasi!', 'success');
    }
  };

  const handleManualSync = async () => {
    if (!syncState.online) {
      notify('Sedang offline. Perubahan disimpan di Turso WASM lokal.', 'error');
      return;
    }
    const ok = await syncOfflineDatabase();
    if (ok) {
      notify('Sinkronisasi Turso Sync-WASM berhasil!', 'success');
    } else {
      const curr = getSyncState();
      notify(curr.lastError || 'Sinkronisasi belum siap.', 'error');
    }
  };

  const isWebOpen = settings.system_open !== 'false';

  const handleToggleWebAccess = async () => {
    if (user?.role !== 'owner' || togglingWeb) return;
    const nextState = !isWebOpen;
    setTogglingWeb(true);
    try {
      const res = await api<{ system_open: boolean }>('/auth/system-status', {
        method: 'PUT',
        body: JSON.stringify({ system_open: nextState }),
      });
      setSettings((prev) => ({ ...prev, system_open: res.system_open ? 'true' : 'false' }));
      notify(
        res.system_open
          ? 'Web kasir DIAKTIFKAN. Karyawan sekarang dapat login.'
          : 'Web kasir DITUTUP. Karyawan (non-Owner) tidak dapat login.',
        res.system_open ? 'success' : 'error'
      );
    } catch (err: any) {
      notify(err.message || 'Gagal mengubah status web.', 'error');
    } finally {
      setTogglingWeb(false);
    }
  };

  const clearPosInitial = useCallback(() => {
    setPosInitialOrder(null);
    setPosInitialTableId(null);
  }, []);

  if (booting) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center text-sm font-semibold text-slate-500">
        Memuat Miku POS...
      </div>
    );
  }

  const toastBanner = toast ? (
    <div
      className={`no-print fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] px-4 py-3 rounded-2xl shadow-xl border flex items-center gap-2.5 text-xs font-bold transition ${
        toast.type === 'success'
          ? 'bg-slate-900 text-white border-slate-800'
          : 'bg-rose-600 text-white border-rose-500'
      }`}
    >
      {toast.type === 'success' ? (
        <CheckCircle2 className="w-4 h-4 text-[#12DAE5] shrink-0" />
      ) : (
        <AlertCircle className="w-4 h-4 text-white shrink-0" />
      )}
      <span>{toast.msg}</span>
    </div>
  ) : null;

  if (!user) {
    return (
      <>
        <LoginPage onLogin={handleLogin} />
        {toastBanner}
      </>
    );
  }

  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, ownerOnly: false },
    { id: 'pos', label: 'Kasir POS', icon: MonitorSmartphone, ownerOnly: false },
    { id: 'tables', label: 'Meja & Merge', icon: UtensilsCrossed, ownerOnly: false },
    { id: 'orders', label: 'Transaksi', icon: Receipt, ownerOnly: false },
    { id: 'expenses', label: 'Pengeluaran', icon: Wallet, ownerOnly: false },
    { id: 'reports', label: 'Laporan', icon: FileBarChart2, ownerOnly: false },
    { id: 'catalog', label: 'Produk & Modifier', icon: Package, ownerOnly: true },
    { id: 'purchasing', label: 'Pembelian & Supplier', icon: Truck, ownerOnly: true },
    { id: 'settings', label: 'Pengaturan & User', icon: Settings, ownerOnly: true },
  ].filter((item) => !item.ownerOnly || user.role === 'owner');

  return (
    <div className="min-h-dvh bg-white text-slate-900 flex">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden no-print"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand */}
        <div className="h-16 px-5 border-b border-slate-100 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#12DAE5] text-slate-950 flex items-center justify-center shadow-sm shadow-[#12DAE5]/30">
              <Flame className="w-5 h-5 stroke-[2.4]" />
            </div>
            <div>
              <div className="font-extrabold text-sm tracking-tight text-slate-900">MIKU POS</div>
              <div className="text-[10px] font-bold text-[#099ca5]">Mie Pedas System</div>
            </div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs font-bold transition ${
                  active
                    ? 'bg-[#E7FBFC] text-slate-950 border border-[#12DAE5]/50 shadow-2xs'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#099ca5]' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* User Footer */}
        <div className="p-3 border-t border-slate-100 space-y-2">
          <div className="px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200/70 flex items-center justify-between">
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 truncate">{user.name}</div>
              <span className="inline-block text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#12DAE5]/25 text-[#088c94] mt-0.5">
                {user.role}
              </span>
            </div>
            <button
              onClick={handleLogout}
              title="Keluar"
              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 min-h-dvh">
        {/* Top Bar */}
        <header className="no-print h-16 bg-white border-b border-slate-200 px-4 lg:px-6 flex items-center justify-between shrink-0 sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="hidden sm:block">
              <span className="text-xs font-extrabold text-slate-900">
                {navItems.find((n) => n.id === activeTab)?.label || 'Miku POS'}
              </span>
              <span className="text-xs text-slate-400 ml-2">• {settings.restaurant_name}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                title="Install Miku POS sebagai Aplikasi (PWA)"
                className="px-2.5 sm:px-3 py-1.5 rounded-xl border border-[#12DAE5] bg-[#E7FBFC] hover:bg-[#d2f7f9] text-[#088c94] text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden md:inline">Install App</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleManualSync}
              title={
                !syncState.online
                  ? 'Mode Offline (Turso Sync-WASM OPFS)'
                  : syncState.pendingChanges > 0
                  ? `${syncState.pendingChanges} perubahan offline menunggu sinkronisasi — Klik untuk sync`
                  : syncState.ready
                  ? 'Database Offline Turso Sync-WASM siap & tersinkron'
                  : 'Sinkronkan Database Offline Turso Sync-WASM'
              }
              className={`px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                !syncState.online
                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                  : syncState.pendingChanges > 0
                  ? 'border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100'
                  : syncState.ready
                  ? 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
              }`}
            >
              {syncState.syncing ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#099ca5]" />
              ) : !syncState.online ? (
                <WifiOff className="w-3.5 h-3.5 text-amber-600" />
              ) : (
                <Cloud className="w-3.5 h-3.5 text-[#099ca5]" />
              )}
              <span className="hidden md:inline">
                {syncState.syncing
                  ? 'Sync...'
                  : !syncState.online
                  ? `Offline${syncState.pendingChanges > 0 ? ` (${syncState.pendingChanges})` : ''}`
                  : syncState.pendingChanges > 0
                  ? `Sync (${syncState.pendingChanges})`
                  : syncState.ready
                  ? 'Offline Siap'
                  : 'Sync DB'}
              </span>
            </button>

            {user.role === 'owner' && (
              <button
                type="button"
                disabled={togglingWeb}
                onClick={handleToggleWebAccess}
                title={
                  isWebOpen
                    ? 'Web Aktif untuk Karyawan — Klik untuk Menutup Akses Karyawan'
                    : 'Web Ditutup untuk Karyawan — Klik untuk Mengaktifkan'
                }
                className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                  isWebOpen
                    ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                    : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
                }`}
              >
                <Power className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isWebOpen ? 'Web: ON' : 'Web: OFF'}</span>
              </button>
            )}

            <button
              onClick={async () => {
                try {
                  const res = await api<{ shift: Shift | null }>('/auth/shifts/current');
                  setCurrentShift(res.shift);
                  setShowShiftModal(true);
                } catch (err: any) {
                  notify(err.message || 'Gagal memuat status shift.', 'error');
                }
              }}
              className={`px-3 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition ${
                currentShift
                  ? 'border-[#12DAE5] bg-[#E7FBFC] text-[#088c94]'
                  : 'border-amber-300 bg-amber-50 text-amber-800'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {currentShift ? `Shift Aktif (${currentShift.user_name.split(' ')[0]})` : 'Buka Shift Kasir'}
            </button>

            {activeTab !== 'pos' && (
              <button
                onClick={() => setActiveTab('pos')}
                className="px-3.5 py-1.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold shadow-2xs transition"
              >
                + Kasir POS
              </button>
            )}
          </div>
        </header>

        {/* Page View */}
        <main className="flex-1 bg-white">
          {activeTab === 'dashboard' && <DashboardPage user={user} onNavigate={setActiveTab} />}
          {activeTab === 'pos' && (
            <PosPage
              settings={settings}
              initialOrder={posInitialOrder}
              initialTableId={posInitialTableId}
              onClearInitial={clearPosInitial}
              onNotify={notify}
            />
          )}
          {activeTab === 'tables' && (
            <TablesPage
              user={user}
              settings={settings}
              onOpenOrderInPos={(order) => {
                setPosInitialOrder(order);
                setActiveTab('pos');
              }}
              onStartNewOrderAtTable={(tableId) => {
                setPosInitialTableId(tableId);
                setActiveTab('pos');
              }}
              onNotify={notify}
            />
          )}
          {activeTab === 'orders' && (
            <OrdersPage
              user={user}
              settings={settings}
              onEditOpenOrder={(order) => {
                setPosInitialOrder(order);
                setActiveTab('pos');
              }}
              onNotify={notify}
            />
          )}
          {activeTab === 'catalog' && user.role === 'owner' && <CatalogPage onNotify={notify} />}
          {activeTab === 'purchasing' && user.role === 'owner' && <PurchasingPage onNotify={notify} />}
          {activeTab === 'expenses' && <ExpensesPage user={user} onNotify={notify} />}
          {activeTab === 'reports' && <ReportsPage settings={settings} />}
          {activeTab === 'settings' && user.role === 'owner' && (
            <SettingsPage
              currentUser={user}
              settings={settings}
              onSettingsUpdated={setSettings}
              onCurrentUserUpdated={setUser}
              onNotify={notify}
            />
          )}
        </main>
      </div>

      {/* Shift Modal */}
      {showShiftModal && (
        <ShiftModal
          currentShift={currentShift}
          onClose={() => setShowShiftModal(false)}
          onSuccess={(s) => {
            setCurrentShift(s);
            notify(s ? 'Shift kasir dibuka.' : 'Shift kasir ditutup.', 'success');
          }}
        />
      )}

      {/* Toast Notification */}
      {toastBanner}
    </div>
  );
}

export default App;
