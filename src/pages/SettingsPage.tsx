import React, { useEffect, useState } from 'react';
import { Users, Settings as SettingsIcon, Clock, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { formatRp } from '../lib/format';
import { SettingsMap, Shift, User } from '../types';

interface SettingsPageProps {
  settings: SettingsMap;
  onSettingsUpdated: (s: SettingsMap) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({
  settings,
  onSettingsUpdated,
  onNotify,
}) => {
  const [tab, setTab] = useState<'store' | 'users' | 'shifts'>('store');
  const [storeForm, setStoreForm] = useState<SettingsMap>(settings);
  const [users, setUsers] = useState<User[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);

  const [newUser, setNewUser] = useState({
    username: '',
    name: '',
    role: 'kasir' as 'kasir' | 'owner',
    pin: '',
    password: '',
  });

  useEffect(() => {
    setStoreForm(settings);
  }, [settings]);

  const loadData = async () => {
    const [uRes, sRes] = await Promise.all([
      api<{ users: User[] }>('/auth/users'),
      api<{ shifts: Shift[] }>('/auth/shifts'),
    ]);
    setUsers(uRes.users);
    setShifts(sRes.shifts);
  };

  useEffect(() => {
    loadData();
  }, []);

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ settings: SettingsMap }>('/auth/settings', {
        method: 'PUT',
        body: JSON.stringify(storeForm),
      });
      onSettingsUpdated(res.settings);
      onNotify('Pengaturan restoran disimpan.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const createUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/auth/users', {
        method: 'POST',
        body: JSON.stringify(newUser),
      });
      setNewUser({ username: '', name: '', role: 'kasir', pin: '', password: '' });
      loadData();
      onNotify('Akun pengguna baru berhasil dibuat.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const toggleUserActive = async (u: User) => {
    await api(`/auth/users/${u.id}`, {
      method: 'PUT',
      body: JSON.stringify({ active: !u.active }),
    });
    loadData();
  };

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Pengaturan & Manajemen User</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola profil struk Miku, pajak PB1, QRIS, akun Kasir/Owner, dan riwayat shift.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => setTab('store')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
              tab === 'store' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <SettingsIcon className="w-3.5 h-3.5 text-[#099ca5]" /> Restoran & Pajak
          </button>
          <button
            onClick={() => setTab('users')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
              tab === 'users' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-[#099ca5]" /> Akun Kasir & Owner
          </button>
          <button
            onClick={() => setTab('shifts')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${
              tab === 'shifts' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Clock className="w-3.5 h-3.5 text-[#099ca5]" /> Riwayat Shift
          </button>
        </div>
      </div>

      {tab === 'store' && (
        <form
          onSubmit={saveSettings}
          className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4 max-w-2xl text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nama Restoran (Header Struk)</label>
              <input
                value={storeForm.restaurant_name || ''}
                onChange={(e) => setStoreForm({ ...storeForm, restaurant_name: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nomor Telepon</label>
              <input
                value={storeForm.phone || ''}
                onChange={(e) => setStoreForm({ ...storeForm, phone: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Alamat Lengkap</label>
            <input
              value={storeForm.address || ''}
              onChange={(e) => setStoreForm({ ...storeForm, address: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Pajak Resto PB1 (%)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={storeForm.tax_percent || '0'}
                onChange={(e) => setStoreForm({ ...storeForm, tax_percent: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono-num"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">Service Charge (%)</label>
              <input
                type="number"
                min={0}
                max={20}
                value={storeForm.service_percent || '0'}
                onChange={(e) => setStoreForm({ ...storeForm, service_percent: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono-num"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block font-bold text-slate-700 mb-1">Nama Merchant QRIS</label>
              <input
                value={storeForm.qris_merchant_name || ''}
                onChange={(e) => setStoreForm({ ...storeForm, qris_merchant_name: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-700 mb-1">NMID QRIS</label>
              <input
                value={storeForm.qris_nmid || ''}
                onChange={(e) => setStoreForm({ ...storeForm, qris_nmid: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 font-mono-num"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Footer Struk Invoice</label>
            <input
              value={storeForm.receipt_footer || ''}
              onChange={(e) => setStoreForm({ ...storeForm, receipt_footer: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
            />
          </div>

          <button
            type="submit"
            className="px-6 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 font-extrabold"
          >
            Simpan Pengaturan
          </button>
        </form>
      )}

      {tab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={createUser}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 text-xs h-fit"
          >
            <div className="flex items-center gap-2 font-extrabold text-sm text-slate-900">
              <UserPlus className="w-4 h-4 text-[#099ca5]" />
              Tambah Akun User
            </div>
            <input
              required
              placeholder="Nama Lengkap (misal: Dina Kasir)"
              value={newUser.name}
              onChange={(e) => setNewUser({ ...newUser, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <input
              required
              placeholder="Username login"
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={newUser.role}
                onChange={(e) => setNewUser({ ...newUser, role: e.target.value as 'kasir' | 'owner' })}
                className="px-3 py-2 rounded-xl border border-slate-200"
              >
                <option value="kasir">Kasir</option>
                <option value="owner">Owner</option>
              </select>
              <input
                required
                placeholder="PIN 4 digit"
                maxLength={6}
                value={newUser.pin}
                onChange={(e) => setNewUser({ ...newUser, pin: e.target.value })}
                className="px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
              />
            </div>
            <input
              required
              type="password"
              placeholder="Password"
              value={newUser.password}
              onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#12DAE5] text-slate-950 font-extrabold"
            >
              Buat Akun
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {users.map((u) => (
              <div key={u.id} className="p-4 flex items-center justify-between text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-sm text-slate-900">{u.name}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        u.role === 'owner'
                          ? 'bg-[#E7FBFC] text-[#088c94]'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {u.role}
                    </span>
                  </div>
                  <div className="text-slate-500 mt-0.5 font-mono-num">
                    @{u.username} • PIN: {u.pin}
                  </div>
                </div>
                <button
                  onClick={() => toggleUserActive(u)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold ${
                    u.active ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {u.active ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'shifts' && (
        <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Kasir</th>
                <th className="px-4 py-3">Waktu Shift</th>
                <th className="px-4 py-3 text-right">Modal Awal</th>
                <th className="px-4 py-3 text-right">Tunai + QRIS</th>
                <th className="px-4 py-3 text-right">Kas Akhir</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shifts.map((s) => (
                <tr key={s.id}>
                  <td className="px-4 py-3 font-bold text-slate-900">{s.user_name}</td>
                  <td className="px-4 py-3 text-slate-500 font-mono-num">
                    <div>Buka: {s.opened_at}</div>
                    {s.closed_at && <div>Tutup: {s.closed_at}</div>}
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num">{formatRp(s.opening_cash)}</td>
                  <td className="px-4 py-3 text-right font-mono-num">
                    <div>Tunai: {formatRp(s.cash_sales)}</div>
                    <div className="text-[#099ca5]">QRIS: {formatRp(s.qris_sales)}</div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono-num font-bold">
                    {s.actual_cash !== null ? formatRp(s.actual_cash) : '-'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                        s.status === 'open'
                          ? 'bg-[#E7FBFC] text-[#088c94]'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {s.status === 'open' ? 'Aktif' : 'Selesai'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
