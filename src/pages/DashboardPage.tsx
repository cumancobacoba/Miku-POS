import React, { useEffect, useState } from 'react';
import {
  TrendingUp,
  Receipt,
  QrCode,
  Banknote,
  UtensilsCrossed,
  AlertTriangle,
  ArrowUpRight,
  ShoppingBag,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRp, formatTime } from '../lib/format';
import { User } from '../types';

interface DashboardData {
  date: string;
  summary: {
    gross_sales: number;
    total_discounts: number;
    net_sales: number;
    transactions_count: number;
    avg_ticket: number;
    tunai_total: number;
    qris_total: number;
    dine_in_count: number;
    takeaway_count: number;
    open_bills_count: number;
    open_bills_value: number;
    purchases_today: number;
    expenses_today: number;
    net_cash_flow: number;
  };
  hourly: Array<{ hour: string; total: number; count: number }>;
  top_products: Array<{ product_name: string; category_name: string; qty: number; revenue: number }>;
  table_stats: { total: number; available: number; occupied: number; merged: number };
  low_stock: Array<{ id: number; sku: string; name: string; stock: number; image_emoji: string }>;
  recent_orders: Array<any>;
}

interface DashboardPageProps {
  user: User;
  onNavigate: (tab: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ user, onNavigate }) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<DashboardData>('/reports/dashboard')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading || !data) {
    return (
      <div className="p-8 flex items-center justify-center text-sm text-slate-500">
        Memuat ringkasan dashboard Miku...
      </div>
    );
  }

  const { summary, hourly, top_products, table_stats, low_stock, recent_orders } = data;
  const maxHourly = Math.max(1, ...hourly.map((h) => h.total));

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Greeting Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-gradient-to-r from-[#E7FBFC] via-white to-white border border-[#12DAE5]/30 rounded-2xl p-5">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#099ca5]">
            Ringkasan Operasional Hari Ini • {data.date}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 mt-1">
            Halo, {user.name}! Semangat jaga rasa pedas Miku 🔥
          </h1>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            onClick={() => onNavigate('tables')}
            className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition"
          >
            Lihat Meja ({table_stats.occupied} Terisi)
          </button>
          <button
            onClick={() => onNavigate('pos')}
            className="px-4 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-sm shadow-[#12DAE5]/30 transition"
          >
            Buka Kasir POS
            <ArrowUpRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Penjualan Bersih Hari Ini</span>
            <div className="w-8 h-8 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 font-mono-num mt-2">
            {formatRp(summary.net_sales)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 flex items-center justify-between">
            <span>{summary.transactions_count} transaksi lunas</span>
            <span className="font-mono-num text-[#099ca5] font-semibold">
              Avg {formatRp(summary.avg_ticket)}
            </span>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Dine In vs Takeaway</span>
            <div className="w-8 h-8 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-extrabold text-slate-900 font-mono-num mt-2">
            {summary.dine_in_count} <span className="text-sm font-semibold text-slate-400">/</span>{' '}
            {summary.takeaway_count}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5">
            Open Bill Aktif: <strong className="text-amber-600">{summary.open_bills_count} meja</strong> ({formatRp(summary.open_bills_value)})
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Metode Pembayaran</span>
            <div className="w-8 h-8 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
              <QrCode className="w-4 h-4" />
            </div>
          </div>
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-slate-600 font-medium">
                <Banknote className="w-3.5 h-3.5 text-emerald-600" /> Tunai
              </span>
              <span className="font-mono-num font-bold text-slate-900">{formatRp(summary.tunai_total)}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="flex items-center gap-1.5 text-slate-600 font-medium">
                <QrCode className="w-3.5 h-3.5 text-[#099ca5]" /> QRIS
              </span>
              <span className="font-mono-num font-bold text-slate-900">{formatRp(summary.qris_total)}</span>
            </div>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-500">Arus Kas & Belanja</span>
            <div className="w-8 h-8 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div
            className={`text-2xl font-extrabold font-mono-num mt-2 ${
              summary.net_cash_flow >= 0 ? 'text-emerald-600' : 'text-rose-600'
            }`}
          >
            {formatRp(summary.net_cash_flow)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1.5 flex items-center justify-between">
            <span>Beli: {formatRp(summary.purchases_today)}</span>
            <span>Keluar: {formatRp(summary.expenses_today)}</span>
          </div>
        </div>
      </div>

      {/* Main Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Hourly Chart */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-bold text-slate-900 text-sm">Grafik Penjualan Per Jam</h2>
              <p className="text-xs text-slate-500">Distribusi omzet dari transaksi lunas hari ini</p>
            </div>
            <button
              onClick={() => onNavigate('reports')}
              className="text-xs font-bold text-[#099ca5] hover:underline"
            >
              Lihat Laporan Printable →
            </button>
          </div>
          <div className="h-52 flex items-end gap-2 pt-4">
            {hourly.map((h) => {
              const pct = Math.max(4, Math.round((h.total / maxHourly) * 100));
              return (
                <div key={h.hour} className="flex-1 flex flex-col items-center gap-1.5 group">
                  <div className="w-full relative flex flex-col items-center justify-end h-40">
                    {h.total > 0 && (
                      <div className="opacity-0 group-hover:opacity-100 transition text-[10px] font-mono-num font-bold bg-slate-900 text-white px-1.5 py-0.5 rounded mb-1 whitespace-nowrap">
                        {formatRp(h.total)}
                      </div>
                    )}
                    <div
                      style={{ height: `${h.total > 0 ? pct : 3}%` }}
                      className={`w-full max-w-[28px] rounded-t-lg transition-all ${
                        h.total > 0 ? 'bg-[#12DAE5] group-hover:bg-[#0cbcc6]' : 'bg-slate-100'
                      }`}
                    />
                  </div>
                  <span className="text-[10px] font-mono-num text-slate-400">{h.hour.slice(0, 2)}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top Products */}
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-slate-900 text-sm">Menu Terlaris Hari Ini</h2>
            <ShoppingBag className="w-4 h-4 text-[#099ca5]" />
          </div>
          {top_products.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">Belum ada penjualan hari ini.</p>
          ) : (
            <div className="space-y-3">
              {top_products.map((p, idx) => (
                <div key={p.product_name} className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg text-xs font-extrabold flex items-center justify-center shrink-0 ${
                        idx === 0
                          ? 'bg-[#12DAE5] text-slate-950'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-800 truncate">{p.product_name}</div>
                      <div className="text-[10px] text-slate-400">{p.category_name}</div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-extrabold font-mono-num text-slate-900">{p.qty} porsi</div>
                    <div className="text-[10px] font-mono-num text-slate-500">{formatRp(p.revenue)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Grid: Recent Orders & Low Stock */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[#099ca5]" />
              Transaksi Terakhir
            </h2>
            <button
              onClick={() => onNavigate('orders')}
              className="text-xs font-bold text-[#099ca5] hover:underline"
            >
              Semua Transaksi →
            </button>
          </div>
          {recent_orders.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">Belum ada transaksi selesai hari ini.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recent_orders.map((o) => (
                <div key={o.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-bold font-mono-num text-slate-900">{o.invoice_number}</div>
                    <div className="text-[11px] text-slate-500">
                      {o.table_label} • {o.customer_name} • {formatTime(o.paid_at || o.created_at)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-bold font-mono-num text-slate-900">{formatRp(o.grand_total)}</div>
                    <span className="inline-block text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#E7FBFC] text-[#088c94]">
                      {o.payment_method}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-bold text-slate-900 text-sm flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-500" />
              Peringatan Stok Menipis
            </h2>
          </div>
          {low_stock.length === 0 ? (
            <div className="py-6 text-center text-xs text-emerald-600 font-semibold">
              Semua stok produk aman! ✅
            </div>
          ) : (
            <div className="space-y-2.5">
              {low_stock.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/70 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-lg">{item.image_emoji}</span>
                    <div>
                      <div className="font-bold text-slate-800">{item.name}</div>
                      <div className="text-[10px] font-mono-num text-slate-500">{item.sku}</div>
                    </div>
                  </div>
                  <span className="font-mono-num font-extrabold text-amber-700 bg-white px-2 py-1 rounded-lg border border-amber-200">
                    Sisa {item.stock}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
