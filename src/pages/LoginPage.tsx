import React, { useEffect, useState } from 'react';
import { Flame, KeyRound, User as UserIcon, ArrowRight, Sparkles, Lock, WifiOff } from 'lucide-react';
import { api, setToken } from '../lib/api';
import { isOpfsSynced } from '../lib/authStorage';
import { User } from '../types';

interface LoginPageProps {
  onLogin: (user: User) => void;
}

export const LoginPage: React.FC<LoginPageProps> = ({ onLogin }) => {
  const [mode, setMode] = useState<'password' | 'pin'>('password');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [systemOpen, setSystemOpen] = useState(true);
  const [isOnline, setIsOnline] = useState(typeof navigator !== 'undefined' ? navigator.onLine : true);

  useEffect(() => {
    api<{ system_open: boolean }>('/auth/system-status')
      .then((res) => setSystemOpen(res.system_open !== false))
      .catch(() => {});

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleLogin = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLoading(true);
    setError('');
    try {
      const payload = mode === 'pin' ? { pin } : { username, password };
      const data = await api<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setToken(data.token);
      onLogin(data.user);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };



  const handlePinDigit = (d: string) => {
    if (pin.length >= 6) return;
    setPin((prev) => prev + d);
  };

  return (
    <div className="min-h-screen bg-white flex flex-col lg:flex-row">
      {/* Left Brand Showcase */}
      <div className="lg:w-1/2 relative overflow-hidden bg-gradient-to-br from-[#E7FBFC] via-white to-[#F0FEFF] border-b lg:border-b-0 lg:border-r border-slate-100 p-8 lg:p-14 flex flex-col justify-between">
        <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-[#12DAE5]/15 blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-[#12DAE5]/20 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#12DAE5] text-slate-950 flex items-center justify-center shadow-lg shadow-[#12DAE5]/30">
            <Flame className="w-6 h-6 stroke-[2.4]" />
          </div>
          <div>
            <div className="font-extrabold text-xl tracking-tight text-slate-900">MIKU POS</div>
            <div className="text-xs font-medium text-[#099ca5]">Mie Pedas Resto Operating System</div>
          </div>
        </div>

        <div className="relative z-10 my-10 lg:my-0 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white border border-[#12DAE5]/40 shadow-2xs text-xs font-semibold text-slate-700">
            <Sparkles className="w-3.5 h-3.5 text-[#0cbcc6]" />
            Vibes Code • Cepat, Bersih & Realtime
          </div>
          <h1 className="text-3xl lg:text-5xl font-extrabold tracking-tight text-slate-900 leading-tight">
            Kelola <span className="text-[#099ca5] underline decoration-[#12DAE5] decoration-4 underline-offset-4">Miku Mie Pedas</span> dalam satu layar.
          </h1>
          <p className="text-sm lg:text-base text-slate-600 max-w-md leading-relaxed">
            Mulai dari level pedas, add-on topping, manajemen meja (pindah & gabung meja), pembayaran Tunai/QRIS, hingga cetak struk & laporan harian.
          </p>

          <div className="grid grid-cols-2 gap-3 max-w-md pt-2">
            <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200/80 shadow-2xs">
              <div className="text-xs font-bold text-slate-900">Dine In & Takeaway</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Nomor invoice otomatis terpisah</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-white/90 border border-slate-200/80 shadow-2xs">
              <div className="text-xs font-bold text-slate-900">Meja & Merge Table</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Open bill, pindah & gabung meja</div>
            </div>
          </div>
        </div>

        <div className="relative z-10 text-xs text-slate-400">
          © {new Date().getFullYear()} Miku — Mie Pedas POS System
        </div>
      </div>

      {/* Right Login Card */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 lg:p-14 bg-white">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="text-2xl font-extrabold text-slate-900">Masuk ke Sistem</h2>
            <p className="text-sm text-slate-500 mt-1">Pilih akun Owner atau Kasir untuk memulai shift.</p>
          </div>

          {/* Mode Toggle */}
          <div className="grid grid-cols-2 p-1 rounded-2xl bg-slate-100">
            <button
              type="button"
              onClick={() => {
                setMode('password');
                setError('');
              }}
              className={`py-2 rounded-xl text-xs font-bold transition ${
                mode === 'password' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Username & Password
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('pin');
                setError('');
              }}
              className={`py-2 rounded-xl text-xs font-bold transition ${
                mode === 'pin' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              Quick PIN Kasir
            </button>
          </div>

          {!isOnline && (
            <div className="p-3.5 rounded-xl bg-slate-100 border border-slate-300 text-xs font-semibold text-slate-800 flex items-start gap-2.5">
              <WifiOff className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">Mode Offline Aktif (Turso Sync-WASM)</div>
                <div className="text-[11px] text-slate-600 mt-0.5">
                  {isOpfsSynced()
                    ? 'Database lokal siap digunakan. Login dengan akun atau PIN yang sudah tersinkron.'
                    : 'Database offline belum tersinkron. Hubungkan ke internet saat login pertama kali.'}
                </div>
              </div>
            </div>
          )}

          {!systemOpen && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs font-semibold text-amber-900 flex items-start gap-2.5">
              <Lock className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <div className="font-extrabold">Web Kasir Sedang Ditutup oleh Owner</div>
                <div className="text-[11px] text-amber-800 mt-0.5">
                  Akses login karyawan (non-Owner) dinonaktifkan sementara. Hanya akun Owner yang dapat masuk.
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {mode === 'password' ? (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Username</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="owner / kasir1"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#12DAE5] focus:ring-2 focus:ring-[#12DAE5]/25"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Password</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-200 text-sm focus:outline-none focus:border-[#12DAE5] focus:ring-2 focus:ring-[#12DAE5]/25"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 font-extrabold text-sm shadow-md shadow-[#12DAE5]/25 transition flex items-center justify-center gap-2"
              >
                <span>{loading ? 'Memverifikasi...' : 'Masuk Sekarang'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                <div className="text-xs font-semibold text-slate-500 mb-2">Masukkan PIN (4 digit)</div>
                <div className="flex justify-center gap-3">
                  {[0, 1, 2, 3].map((i) => (
                    <div
                      key={i}
                      className={`w-4 h-4 rounded-full border-2 transition ${
                        pin.length > i ? 'bg-[#12DAE5] border-[#12DAE5] scale-110' : 'border-slate-300 bg-white'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Clear', '0', '⌫'].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      if (key === 'Clear') setPin('');
                      else if (key === '⌫') setPin((p) => p.slice(0, -1));
                      else handlePinDigit(key);
                    }}
                    className="py-3.5 rounded-xl border border-slate-200 bg-white hover:bg-[#E7FBFC] hover:border-[#12DAE5] font-bold text-slate-800 text-sm transition"
                  >
                    {key}
                  </button>
                ))}
              </div>

              <button
                type="submit"
                disabled={loading || pin.length < 4}
                className="w-full py-3 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] disabled:opacity-40 text-slate-950 font-extrabold text-sm shadow-md shadow-[#12DAE5]/25 transition"
              >
                {loading ? 'Memverifikasi...' : 'Masuk dengan PIN'}
              </button>
            </form>
          )}


        </div>
      </div>
    </div>
  );
};
