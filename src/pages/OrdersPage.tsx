import React, { useEffect, useState } from 'react';
import { Search, Printer, ChefHat, Edit, Ban } from 'lucide-react';
import { api } from '../lib/api';
import { formatRp, todayISO } from '../lib/format';
import { Order, SettingsMap, User } from '../types';
import { ReceiptModal } from '../components/ReceiptModal';

interface OrdersPageProps {
  user: User;
  settings: SettingsMap;
  onEditOpenOrder: (order: Order) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const OrdersPage: React.FC<OrdersPageProps> = ({
  user,
  settings,
  onEditOpenOrder,
  onNotify,
}) => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [date, setDate] = useState(todayISO());
  const [status, setStatus] = useState('all');
  const [orderType, setOrderType] = useState('all');
  const [search, setSearch] = useState('');
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [receiptMode, setReceiptMode] = useState<'invoice' | 'kitchen'>('invoice');

  const loadOrders = async () => {
    const params = new URLSearchParams();
    if (date) params.set('date', date);
    if (status !== 'all') params.set('status', status);
    if (orderType !== 'all') params.set('order_type', orderType);
    if (search.trim()) params.set('search', search.trim());
    const data = await api<{ orders: Order[] }>(`/orders?${params.toString()}`);
    setOrders(data.orders);
  };

  useEffect(() => {
    loadOrders();
  }, [date, status, orderType]);

  const handleVoid = async (order: Order) => {
    const reason = window.prompt(`Alasan void invoice ${order.invoice_number}?`, 'Salah input pesanan');
    if (!reason) return;
    try {
      await api(`/orders/${order.id}/void`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      onNotify(`Invoice ${order.invoice_number} berhasil di-void.`, 'success');
      loadOrders();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Riwayat Transaksi & Invoice</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pantau order Dine In (MIKU-DI) dan Takeaway (MIKU-TA), cetak ulang invoice, atau edit Open Bill.
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center gap-3">
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
        />
        <select
          value={orderType}
          onChange={(e) => setOrderType(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
        >
          <option value="all">Semua Tipe</option>
          <option value="dine_in">Dine In</option>
          <option value="takeaway">Takeaway</option>
        </select>
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
        >
          <option value="all">Semua Status</option>
          <option value="paid">Lunas (Paid)</option>
          <option value="open">Open Bill</option>
          <option value="void">Void / Batal</option>
        </select>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadOrders();
          }}
          className="flex-1 min-w-[220px] flex items-center gap-2"
        >
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nomor invoice, meja, atau nama..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
          >
            Cari
          </button>
        </form>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[11px]">
              <tr>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Tipe & Meja</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Item</th>
                <th className="px-4 py-3">Pembayaran</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-400">
                    Tidak ada transaksi pada filter ini.
                  </td>
                </tr>
              ) : (
                orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <div className="font-mono-num font-bold text-slate-900">{o.invoice_number}</div>
                      <div className="text-[10px] text-slate-400">{o.created_at}</div>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          o.order_type === 'dine_in'
                            ? 'bg-[#E7FBFC] text-[#088c94]'
                            : 'bg-purple-50 text-purple-700'
                        }`}
                      >
                        {o.order_type === 'dine_in' ? 'Dine In' : 'Takeaway'}
                      </span>
                      <div className="font-semibold text-slate-700 mt-0.5">{o.table_label}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-800">{o.customer_name}</div>
                      <div className="text-[10px] text-slate-400">Kasir: {o.cashier_name}</div>
                    </td>
                    <td className="px-4 py-3 max-w-[220px]">
                      <div className="truncate text-slate-700">
                        {o.items.map((i) => `${i.quantity}x ${i.product_name}`).join(', ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 uppercase font-bold text-slate-700">
                      {o.payment_method || '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono-num font-extrabold text-slate-900">
                      {formatRp(o.grand_total)}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          o.status === 'paid'
                            ? 'bg-emerald-50 text-emerald-700'
                            : o.status === 'open'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {o.status === 'paid' ? 'Lunas' : o.status === 'open' ? 'Open Bill' : 'Void'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {o.status === 'open' && (
                          <button
                            onClick={() => onEditOpenOrder(o)}
                            title="Lanjutkan di POS"
                            className="p-1.5 rounded-lg bg-[#E7FBFC] text-[#088c94] hover:bg-[#12DAE5]/30"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setReceiptMode('invoice');
                            setReceiptOrder(o);
                          }}
                          title="Cetak Invoice"
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                        >
                          <Printer className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setReceiptMode('kitchen');
                            setReceiptOrder(o);
                          }}
                          title="Cetak Tiket Dapur"
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                        >
                          <ChefHat className="w-3.5 h-3.5" />
                        </button>
                        {user.role === 'owner' && o.status !== 'void' && (
                          <button
                            onClick={() => handleVoid(o)}
                            title="Void Transaksi"
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={settings}
          initialMode={receiptMode}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
};
