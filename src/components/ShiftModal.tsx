import React, { useState } from 'react';
import { X, Wallet, Lock, Unlock } from 'lucide-react';
import { Shift } from '../types';
import { formatRp } from '../lib/format';
import { api } from '../lib/api';

interface ShiftModalProps {
  currentShift: Shift | null;
  onClose: () => void;
  onSuccess: (shift: Shift | null) => void;
}

export const ShiftModal: React.FC<ShiftModalProps> = ({ currentShift, onClose, onSuccess }) => {
  const [openingCash, setOpeningCash] = useState(300000);
  const [actualCash, setActualCash] = useState(currentShift?.expected_cash || 0);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const data = await api<{ shift: Shift }>('/auth/shifts/open', {
        method: 'POST',
        body: JSON.stringify({ opening_cash: openingCash, notes }),
      });
      onSuccess(data.shift);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentShift) return;
    setLoading(true);
    setError('');
    try {
      await api(`/auth/shifts/${currentShift.id}/close`, {
        method: 'POST',
        body: JSON.stringify({ actual_cash: actualCash, notes }),
      });
      onSuccess(null);
      onClose();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const variance = currentShift ? actualCash - currentShift.expected_cash : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
              <Wallet className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-sm">
                {currentShift ? 'Tutup Shift Kasir' : 'Buka Shift Kasir'}
              </h3>
              <p className="text-xs text-slate-500">
                {currentShift ? `Aktif sejak ${currentShift.opened_at}` : 'Catat modal kas awal laci kasir'}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100">
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="mx-6 mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
            {error}
          </div>
        )}

        {!currentShift ? (
          <form onSubmit={handleOpenShift} className="p-6 space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Modal Awal Laci (Rp)</label>
              <input
                type="number"
                min={0}
                value={openingCash}
                onChange={(e) => setOpeningCash(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono-num text-sm font-semibold focus:outline-none focus:border-[#12DAE5]"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Catatan Shift</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Misal: Shift Pagi - Laci lengkap"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#12DAE5]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 font-bold text-sm flex items-center justify-center gap-2 shadow-sm"
            >
              <Unlock className="w-4 h-4" />
              {loading ? 'Memproses...' : 'Buka Shift Sekarang'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleCloseShift} className="p-6 space-y-4">
            <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-xs border border-slate-200/80">
              <div className="flex justify-between">
                <span className="text-slate-500">Kasir</span>
                <span className="font-semibold">{currentShift.user_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Modal Awal</span>
                <span className="font-mono-num">{formatRp(currentShift.opening_cash)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Penjualan Tunai (+)</span>
                <span className="font-mono-num text-emerald-600">{formatRp(currentShift.cash_sales)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Penjualan QRIS (Non-tunai)</span>
                <span className="font-mono-num text-sky-600">{formatRp(currentShift.qris_sales)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Pengeluaran Kas Kasir (-)</span>
                <span className="font-mono-num text-rose-600">-{formatRp(currentShift.expenses_cash)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 font-bold text-sm">
                <span>Uang Tunai Seharusnya</span>
                <span className="font-mono-num">{formatRp(currentShift.expected_cash)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Hitung Uang Fisik di Laci (Rp)
              </label>
              <input
                type="number"
                min={0}
                value={actualCash}
                onChange={(e) => setActualCash(Number(e.target.value))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 font-mono-num text-sm font-bold focus:outline-none focus:border-[#12DAE5]"
              />
              <div
                className={`mt-1.5 text-xs font-semibold font-mono-num ${
                  variance === 0 ? 'text-emerald-600' : variance > 0 ? 'text-sky-600' : 'text-rose-600'
                }`}
              >
                Selisih: {variance === 0 ? 'Pas (Rp 0)' : formatRp(variance)}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">Catatan Tutup Shift</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan serah terima kas..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#12DAE5]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm flex items-center justify-center gap-2"
            >
              <Lock className="w-4 h-4" />
              {loading ? 'Menutup Shift...' : 'Konfirmasi Tutup Shift'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
