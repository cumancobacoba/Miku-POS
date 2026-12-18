import React, { useEffect, useMemo, useState } from 'react';
import { Printer, Calendar, Flame, ChevronLeft, ChevronRight, LayoutDashboard, Package, Receipt } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateID, formatMonthID, formatRp, todayISO } from '../lib/format';
import { SettingsMap } from '../types';

type ReportPeriod = 'daily' | 'monthly' | 'yearly';

interface ReportData {
  period?: ReportPeriod;
  date: string;
  summary: {
    total_invoices: number;
    gross_sales: number;
    item_discount_total: number;
    order_discount_total: number;
    total_discounts: number;
    tax_total: number;
    service_total: number;
    net_sales: number;
    tunai_count: number;
    tunai_total: number;
    qris_count: number;
    qris_total: number;
    dine_in_count: number;
    dine_in_total: number;
    takeaway_count: number;
    takeaway_total: number;
    purchases_total: number;
    expenses_total: number;
    net_cash_flow: number;
  };
  by_category: Array<{ category: string; qty: number; total: number }>;
  by_product: Array<{ product_name: string; category_name: string; qty: number; total: number }>;
  by_spice_level: Array<{ level: string; qty: number }>;
  orders: Array<any>;
  purchases: Array<any>;
  expenses: Array<any>;
}

interface ReportsPageProps {
  settings: SettingsMap;
}

type ReportPageNum = 1 | 2 | 3;

export const ReportsPage: React.FC<ReportsPageProps> = ({ settings }) => {
  const today = todayISO();
  const [period, setPeriod] = useState<ReportPeriod>('daily');
  const [dailyDate, setDailyDate] = useState(today);
  const [monthValue, setMonthValue] = useState(today.slice(0, 7));
  const [yearValue, setYearValue] = useState(today.slice(0, 4));
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [currentPage, setCurrentPage] = useState<ReportPageNum>(1);

  const selectedDateParam = period === 'daily' ? dailyDate : period === 'monthly' ? monthValue : yearValue;

  const yearOptions = useMemo(() => {
    const currentYear = Number(today.slice(0, 4)) || new Date().getFullYear();
    return Array.from({ length: 6 }, (_, i) => String(currentYear - i));
  }, [today]);

  useEffect(() => {
    setLoading(true);
    setError('');
    api<ReportData>(`/reports/period?period=${period}&date=${encodeURIComponent(selectedDateParam)}`)
      .then(setReport)
      .catch((err: any) => setError(err.message || 'Gagal memuat laporan.'))
      .finally(() => setLoading(false));
  }, [period, selectedDateParam]);

  const periodTitle =
    period === 'daily'
      ? 'LAPORAN PENJUALAN HARIAN'
      : period === 'monthly'
      ? 'LAPORAN PENJUALAN BULANAN'
      : 'LAPORAN PENJUALAN TAHUNAN';

  const periodDisplayLabel = (val: string) => {
    if (period === 'yearly') return `Tahun ${val.slice(0, 4)}`;
    if (period === 'monthly') return formatMonthID(val);
    return formatDateID(val);
  };

  const pages: Array<{ page: ReportPageNum; label: string; icon: React.ReactNode }> = [
    {
      page: 1,
      label: '1. Dashboard',
      icon: <LayoutDashboard className="w-3.5 h-3.5" />,
    },
    {
      page: 2,
      label: `2. Penjualan Per Produk${report ? ` (${report.by_product.length})` : ''}`,
      icon: <Package className="w-3.5 h-3.5" />,
    },
    {
      page: 3,
      label: `3. Daftar Transaksi Lunas${report ? ` (${report.orders.length})` : ''}`,
      icon: <Receipt className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      {/* Controls - hidden on print */}
      <div className="no-print flex flex-col gap-4 bg-white rounded-2xl border border-slate-200 p-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">Laporan Penjualan</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih periode Harian, Bulanan, atau Tahunan — lengkap dengan metode bayar, produk, level pedas, pembelian & pengeluaran (Siap Cetak A4).
            </p>
          </div>
          <button
            onClick={() => window.print()}
            className="px-4 py-2 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm shrink-0"
          >
            <Printer className="w-4 h-4" />
            Cetak Laporan
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          {/* Period Switcher */}
          <div className="inline-flex p-1 rounded-xl bg-slate-100 w-fit">
            {(
              [
                { id: 'daily', label: 'Harian' },
                { id: 'monthly', label: 'Bulanan' },
                { id: 'yearly', label: 'Tahunan' },
              ] as Array<{ id: ReportPeriod; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriod(opt.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition ${
                  period === opt.id
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Period Value Picker */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500">
              {period === 'daily' ? 'Tanggal:' : period === 'monthly' ? 'Bulan:' : 'Tahun:'}
            </span>
            {period === 'daily' && (
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                  className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                />
              </div>
            )}
            {period === 'monthly' && (
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="month"
                  value={monthValue}
                  onChange={(e) => setMonthValue(e.target.value)}
                  className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
                />
              </div>
            )}
            {period === 'yearly' && (
              <select
                value={yearValue}
                onChange={(e) => setYearValue(e.target.value)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold bg-white"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>
                    Tahun {y}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Top Section Pagination Tabs - hidden on print */}
      {!loading && report && (
        <div className="no-print flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl border border-slate-200 p-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {pages.map((p) => {
              const active = currentPage === p.page;
              return (
                <button
                  key={p.page}
                  type="button"
                  onClick={() => setCurrentPage(p.page)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                    active
                      ? 'bg-[#12DAE5] text-slate-950 shadow-2xs'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {p.icon}
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>
          <div className="text-[11px] font-bold text-slate-500 px-2">
            Halaman {currentPage} / 3
          </div>
        </div>
      )}

      {loading ? (
        <div className="p-12 text-center text-xs text-slate-400">Menyiapkan laporan...</div>
      ) : error || !report ? (
        <div className="p-8 text-center text-xs font-semibold text-rose-600 bg-rose-50 border border-rose-200 rounded-2xl">
          {error || 'Data laporan tidak tersedia.'}
        </div>
      ) : (
        <div className="print-area bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 space-y-6 shadow-2xs">
          {/* Report Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-2 border-slate-900 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-[#12DAE5] text-slate-950 flex items-center justify-center shrink-0">
                <Flame className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {settings.restaurant_name || 'MIKU — Mie Pedas'}
                </h2>
                <div className="text-xs text-slate-500">{settings.address}</div>
              </div>
            </div>
            <div className="sm:text-right">
              <div className="text-xs font-extrabold uppercase tracking-wider text-[#099ca5]">
                {periodTitle}
              </div>
              <div className="text-sm font-bold text-slate-900">{periodDisplayLabel(report.date)}</div>
            </div>
          </div>

          {/* PAGE 1: Dashboard (Ringkasan, Rincian Pendapatan, Channel & Level Pedas) */}
          <div className={currentPage === 1 ? 'space-y-6' : 'hidden print:block print:space-y-6'}>
            {/* Summary Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Penjualan Bersih</div>
                <div className="text-lg font-extrabold font-mono-num text-slate-900 mt-1">
                  {formatRp(report.summary.net_sales)}
                </div>
                <div className="text-[10px] text-slate-500">{report.summary.total_invoices} invoice lunas</div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Tunai vs QRIS</div>
                <div className="text-xs font-mono-num font-bold text-slate-900 mt-1">
                  Tunai: {formatRp(report.summary.tunai_total)} ({report.summary.tunai_count})
                </div>
                <div className="text-xs font-mono-num font-bold text-[#088c94]">
                  QRIS: {formatRp(report.summary.qris_total)} ({report.summary.qris_count})
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[11px] font-semibold text-slate-500">Pembelian & Pengeluaran</div>
                <div className="text-xs font-mono-num font-bold text-rose-600 mt-1">
                  Beli: {formatRp(report.summary.purchases_total)}
                </div>
                <div className="text-xs font-mono-num font-bold text-rose-600">
                  Keluar: {formatRp(report.summary.expenses_total)}
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#E7FBFC] border border-[#12DAE5]/50">
                <div className="text-[11px] font-bold text-[#088c94]">Arus Kas Bersih</div>
                <div className="text-lg font-extrabold font-mono-num text-slate-900 mt-1">
                  {formatRp(report.summary.net_cash_flow)}
                </div>
                <div className="text-[10px] text-slate-600">Omzet - Beli - Keluar</div>
              </div>
            </div>

            {/* Financial Breakdown & Order Type */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
                <h3 className="font-extrabold text-slate-900 mb-2">Rincian Pendapatan</h3>
                <div className="flex justify-between">
                  <span className="text-slate-500">Penjualan Kotor (Sebelum Diskon)</span>
                  <span className="font-mono-num font-semibold">{formatRp(report.summary.gross_sales)}</span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span>Total Diskon Item & General</span>
                  <span className="font-mono-num font-semibold">-{formatRp(report.summary.total_discounts)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Pajak PB1 Terkumpul</span>
                  <span className="font-mono-num font-semibold">{formatRp(report.summary.tax_total)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Service Charge</span>
                  <span className="font-mono-num font-semibold">{formatRp(report.summary.service_total)}</span>
                </div>
                <div className="flex justify-between pt-2 border-t border-slate-200 font-extrabold text-sm">
                  <span>Total Penjualan Bersih</span>
                  <span className="font-mono-num">{formatRp(report.summary.net_sales)}</span>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl p-4 space-y-1.5">
                <h3 className="font-extrabold text-slate-900 mb-2">Channel & Level Pedas Favorit</h3>
                <div className="flex justify-between">
                  <span className="text-slate-500">Dine In ({report.summary.dine_in_count}x)</span>
                  <span className="font-mono-num font-bold">{formatRp(report.summary.dine_in_total)}</span>
                </div>
                <div className="flex justify-between pb-2 border-b border-slate-100">
                  <span className="text-slate-500">Takeaway ({report.summary.takeaway_count}x)</span>
                  <span className="font-mono-num font-bold">{formatRp(report.summary.takeaway_total)}</span>
                </div>
                <div className="pt-1 space-y-1">
                  {report.by_spice_level.length === 0 ? (
                    <div className="text-slate-400">Tidak ada data level pedas</div>
                  ) : (
                    report.by_spice_level.map((s) => (
                      <div key={s.level} className="flex justify-between">
                        <span className="text-slate-600">{s.level}</span>
                        <span className="font-mono-num font-bold">{s.qty} porsi</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* PAGE 2: Product Breakdown */}
          <div className={currentPage === 2 ? 'block' : 'hidden print:block'}>
            <h3 className="font-extrabold text-xs uppercase tracking-wider text-slate-600 mb-2">
              Penjualan Per Produk
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">Produk</th>
                    <th className="px-3 py-2">Kategori</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Omzet</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.by_product.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-3 py-4 text-center text-slate-400">
                        Tidak ada penjualan produk pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    report.by_product.map((p) => (
                      <tr key={p.product_name}>
                        <td className="px-3 py-2 font-semibold text-slate-800">{p.product_name}</td>
                        <td className="px-3 py-2 text-slate-500">{p.category_name}</td>
                        <td className="px-3 py-2 text-right font-mono-num font-bold">{p.qty}</td>
                        <td className="px-3 py-2 text-right font-mono-num font-bold">{formatRp(p.total)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* PAGE 3: Invoice List */}
          <div className={currentPage === 3 ? 'block' : 'hidden print:block'}>
            <h3 className="font-extrabold text-xs uppercase tracking-wider text-slate-600 mb-2">
              Daftar Transaksi Lunas ({report.orders.length})
            </h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 font-bold text-slate-600">
                  <tr>
                    <th className="px-3 py-2">No. Invoice</th>
                    <th className="px-3 py-2">{period === 'daily' ? 'Jam' : 'Tanggal / Jam'}</th>
                    <th className="px-3 py-2">Tipe / Meja</th>
                    <th className="px-3 py-2">Metode</th>
                    <th className="px-3 py-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.orders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-400">
                        Belum ada transaksi lunas pada periode ini.
                      </td>
                    </tr>
                  ) : (
                    report.orders.map((o) => {
                      const ts = String(o.paid_at || o.created_at || '');
                      return (
                        <tr key={o.id}>
                          <td className="px-3 py-2 font-mono-num font-bold">{o.invoice_number}</td>
                          <td className="px-3 py-2 font-mono-num">
                            {period === 'daily' ? ts.slice(11, 16) : ts.slice(0, 16)}
                          </td>
                          <td className="px-3 py-2">{o.table_label}</td>
                          <td className="px-3 py-2 uppercase font-bold">{o.payment_method}</td>
                          <td className="px-3 py-2 text-right font-mono-num font-bold">{formatRp(o.grand_total)}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Bottom Pagination Controls - hidden on print */}
          <div className="no-print pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={currentPage === 1}
              onClick={() => setCurrentPage((p) => (p > 1 ? ((p - 1) as ReportPageNum) : p))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1"
            >
              <ChevronLeft className="w-4 h-4" />
              Sebelumnya
            </button>

            <div className="flex items-center gap-1.5">
              {([1, 2, 3] as ReportPageNum[]).map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => setCurrentPage(num)}
                  className={`w-8 h-8 rounded-xl text-xs font-extrabold transition ${
                    currentPage === num
                      ? 'bg-[#12DAE5] text-slate-950 shadow-2xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {num}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={currentPage === 3}
              onClick={() => setCurrentPage((p) => (p < 3 ? ((p + 1) as ReportPageNum) : p))}
              className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-bold text-slate-700 flex items-center gap-1"
            >
              Berikutnya
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="pt-4 border-t border-slate-200 flex justify-between text-[11px] text-slate-400">
            <span>Dicetak oleh Sistem POS Miku (Mie Pedas)</span>
            <span>Waktu Cetak: {new Date().toLocaleString('id-ID')}</span>
          </div>
        </div>
      )}
    </div>
  );
};
