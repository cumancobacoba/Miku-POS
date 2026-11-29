import React, { useEffect, useState } from 'react';
import { Wallet, Trash2, PlusCircle } from 'lucide-react';
import { api } from '../lib/api';
import { formatRp, todayISO } from '../lib/format';
import { Expense, User } from '../types';

interface ExpensesPageProps {
  user: User;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

const EXPENSE_CATEGORIES = [
  'Bahan Baku Harian',
  'Gas & Listrik',
  'Kemasan & Sumpit',
  'Gaji & Bonus Karyawan',
  'Kebersihan & Perawatan',
  'Sewa & Utilitas',
  'Lain-lain',
];

export const ExpensesPage: React.FC<ExpensesPageProps> = ({ user, onNotify }) => {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [dateFilter, setDateFilter] = useState(todayISO());
  const [form, setForm] = useState({
    expense_date: todayISO(),
    category: 'Bahan Baku Harian',
    title: '',
    amount: 0,
    payment_source: 'kas_kasir' as 'kas_kasir' | 'transfer_owner',
    notes: '',
  });

  const loadExpenses = async () => {
    const q = dateFilter ? `?date=${dateFilter}` : '';
    const data = await api<{ expenses: Expense[] }>(`/inventory/expenses${q}`);
    setExpenses(data.expenses);
  };

  useEffect(() => {
    loadExpenses();
  }, [dateFilter]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/inventory/expenses', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({
        expense_date: todayISO(),
        category: 'Bahan Baku Harian',
        title: '',
        amount: 0,
        payment_source: 'kas_kasir',
        notes: '',
      });
      loadExpenses();
      onNotify('Pengeluaran berhasil dicatat.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Hapus catatan pengeluaran ini?')) return;
    try {
      await api(`/inventory/expenses/${id}`, { method: 'DELETE' });
      loadExpenses();
      onNotify('Pengeluaran dihapus.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const totalAmount = expenses.reduce((s, e) => s + e.amount, 0);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Catatan Pengeluaran Operasional</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Catat pengeluaran harian dari laci kasir atau transfer owner agar laporan keuangan akurat.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold bg-white"
          />
          <button
            onClick={() => setDateFilter('')}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-50"
          >
            Semua Tanggal
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit text-xs"
        >
          <div className="flex items-center gap-2">
            <PlusCircle className="w-4 h-4 text-[#099ca5]" />
            <h3 className="font-extrabold text-sm text-slate-900">Tambah Pengeluaran</h3>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Tanggal</label>
            <input
              type="date"
              required
              value={form.expense_date}
              onChange={(e) => setForm({ ...form, expense_date: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Kategori</label>
            <select
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Keterangan / Nama Pengeluaran</label>
            <input
              required
              placeholder="Misal: Beli Es Batu 3 Karung"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Nominal (Rp)</label>
            <input
              type="number"
              required
              min={1}
              value={form.amount || ''}
              onChange={(e) => setForm({ ...form, amount: Number(e.target.value) })}
              placeholder="50000"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num font-bold"
            />
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Sumber Dana</label>
            <select
              value={form.payment_source}
              onChange={(e) =>
                setForm({ ...form, payment_source: e.target.value as 'kas_kasir' | 'transfer_owner' })
              }
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            >
              <option value="kas_kasir">Kas Laci Kasir</option>
              <option value="transfer_owner">Transfer / Kas Owner</option>
            </select>
          </div>

          <div>
            <label className="block font-bold text-slate-700 mb-1">Catatan (Opsional)</label>
            <input
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Detail nota..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>

          <button
            type="submit"
            className="w-full py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 font-extrabold"
          >
            Simpan Pengeluaran
          </button>
        </form>

        {/* List */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-[#E7FBFC] border border-[#12DAE5]/40 rounded-2xl p-4 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-5 h-5 text-[#099ca5]" />
              <span className="text-xs font-bold text-slate-700">
                Total Pengeluaran ({expenses.length} item)
              </span>
            </div>
            <span className="font-mono-num font-extrabold text-lg text-rose-600">
              {formatRp(totalAmount)}
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {expenses.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-400">
                Belum ada pengeluaran tercatat untuk filter ini.
              </div>
            ) : (
              expenses.map((ex) => (
                <div key={ex.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 text-[10px] font-bold">
                        {ex.category}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ex.payment_source === 'kas_kasir'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-sky-50 text-sky-700'
                        }`}
                      >
                        {ex.payment_source === 'kas_kasir' ? 'Kas Kasir' : 'Transfer Owner'}
                      </span>
                    </div>
                    <div className="font-bold text-sm text-slate-900 mt-1">{ex.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {ex.expense_date} • Dicatat oleh {ex.created_by_name}
                      {ex.notes ? ` • ${ex.notes}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="font-mono-num font-extrabold text-sm text-rose-600">
                      -{formatRp(ex.amount)}
                    </span>
                    {user.role === 'owner' && (
                      <button
                        onClick={() => handleDelete(ex.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
