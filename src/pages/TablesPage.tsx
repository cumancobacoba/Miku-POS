import React, { useEffect, useState } from 'react';
import {
  UtensilsCrossed,
  ArrowRightLeft,
  Combine,
  Split,
  Plus,
  Edit,
  CreditCard,
  Printer,
  X,
  Users,
  Trash2,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatRp } from '../lib/format';
import { Order, RestaurantTable, SettingsMap, User } from '../types';
import { ReceiptModal } from '../components/ReceiptModal';

interface TablesPageProps {
  user: User;
  settings: SettingsMap;
  onOpenOrderInPos: (order: Order) => void;
  onStartNewOrderAtTable: (tableId: number) => void;
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const TablesPage: React.FC<TablesPageProps> = ({
  user,
  settings,
  onOpenOrderInPos,
  onStartNewOrderAtTable,
  onNotify,
}) => {
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [selectedTable, setSelectedTable] = useState<RestaurantTable | null>(null);
  const [moveTargetId, setMoveTargetId] = useState<number | ''>('');
  const [showMoveModal, setShowMoveModal] = useState(false);

  // Merge Table state
  const [showMergeModal, setShowMergeModal] = useState(false);
  const [mergePrimaryId, setMergePrimaryId] = useState<number | ''>('');
  const [mergeSecondaryIds, setMergeSecondaryIds] = useState<number[]>([]);

  // Pay modal for occupied table
  const [payOrder, setPayOrder] = useState<Order | null>(null);
  const [payMethod, setPayMethod] = useState<'tunai' | 'qris'>('tunai');
  const [cashReceived, setCashReceived] = useState(0);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);

  // Add Table modal (Owner)
  const [showAddTable, setShowAddTable] = useState(false);
  const [newTableNum, setNewTableNum] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');
  const [newTableArea, setNewTableArea] = useState('Indoor');
  const [newTableCap, setNewTableCap] = useState(4);

  const loadTables = async () => {
    const data = await api<{ tables: RestaurantTable[] }>('/tables');
    setTables(data.tables);
    if (selectedTable) {
      const updated = data.tables.find((t) => t.id === selectedTable.id) || null;
      setSelectedTable(updated);
    }
  };

  useEffect(() => {
    loadTables();
  }, []);

  const areas = Array.from(new Set(tables.map((t) => t.area)));
  const availableTables = tables.filter((t) => t.status === 'available');

  const handleMoveTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable || !moveTargetId) return;
    try {
      const res = await api<{ tables: RestaurantTable[]; message: string }>('/tables/move', {
        method: 'POST',
        body: JSON.stringify({ from_table_id: selectedTable.id, to_table_id: Number(moveTargetId) }),
      });
      setTables(res.tables);
      setShowMoveModal(false);
      setSelectedTable(null);
      setMoveTargetId('');
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleMergeTables = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergePrimaryId || mergeSecondaryIds.length === 0) return;
    try {
      const res = await api<{ tables: RestaurantTable[]; message: string }>('/tables/merge', {
        method: 'POST',
        body: JSON.stringify({
          primary_table_id: Number(mergePrimaryId),
          secondary_table_ids: mergeSecondaryIds,
        }),
      });
      setTables(res.tables);
      setShowMergeModal(false);
      setMergePrimaryId('');
      setMergeSecondaryIds([]);
      setSelectedTable(null);
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleUnmerge = async (tableId: number) => {
    try {
      const res = await api<{ tables: RestaurantTable[]; message: string }>('/tables/unmerge', {
        method: 'POST',
        body: JSON.stringify({ table_id: tableId }),
      });
      setTables(res.tables);
      setSelectedTable(null);
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleQuickPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payOrder) return;
    try {
      const res = await api<{ order: Order }>(`/orders/${payOrder.id}/pay`, {
        method: 'POST',
        body: JSON.stringify({
          payment_method: payMethod,
          cash_received: cashReceived,
        }),
      });
      setPayOrder(null);
      setSelectedTable(null);
      await loadTables();
      setReceiptOrder(res.order);
      onNotify(`Meja dibayar (${res.order.invoice_number})!`, 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api<{ tables: RestaurantTable[] }>('/tables', {
        method: 'POST',
        body: JSON.stringify({
          table_number: newTableNum,
          label: newTableLabel,
          area: newTableArea,
          capacity: newTableCap,
        }),
      });
      setTables(res.tables);
      setShowAddTable(false);
      setNewTableNum('');
      setNewTableLabel('');
      onNotify('Meja baru ditambahkan.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleDeleteTable = async (tableId: number) => {
    try {
      const res = await api<{ tables: RestaurantTable[] }>(`/tables/${tableId}`, {
        method: 'DELETE',
      });
      setTables(res.tables);
      setSelectedTable(null);
      onNotify('Meja dihapus.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Manajemen Meja & Floor Plan</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Klik meja untuk membuat pesanan, melihat Open Bill, Pindah Meja, atau Merge Table.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setMergePrimaryId(selectedTable?.id || '');
              setMergeSecondaryIds([]);
              setShowMergeModal(true);
            }}
            className="px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-[#E7FBFC] hover:border-[#12DAE5] text-xs font-bold text-slate-800 flex items-center gap-1.5 transition"
          >
            <Combine className="w-4 h-4 text-[#099ca5]" />
            Gabung Meja (Merge)
          </button>
          {user.role === 'owner' && (
            <button
              onClick={() => setShowAddTable(true)}
              className="px-3.5 py-2 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition"
            >
              <Plus className="w-4 h-4" />
              Tambah Meja
            </button>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-4 text-xs">
        <span className="flex items-center gap-1.5 font-semibold text-slate-600">
          <span className="w-3 h-3 rounded-full bg-emerald-400" /> Kosong ({availableTables.length})
        </span>
        <span className="flex items-center gap-1.5 font-semibold text-slate-600">
          <span className="w-3 h-3 rounded-full bg-[#12DAE5]" /> Terisi (
          {tables.filter((t) => t.status === 'occupied').length})
        </span>
        <span className="flex items-center gap-1.5 font-semibold text-slate-600">
          <span className="w-3 h-3 rounded-full bg-amber-400" /> Digabung (
          {tables.filter((t) => t.status === 'merged').length})
        </span>
      </div>

      {/* Tables by Area */}
      <div className="space-y-6">
        {areas.map((area) => (
          <div key={area} className="space-y-3">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">{area}</h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
              {tables
                .filter((t) => t.area === area)
                .map((t) => {
                  const parent = t.merged_into_table_id
                    ? tables.find((p) => p.id === t.merged_into_table_id)
                    : null;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setSelectedTable(t)}
                      className={`p-4 rounded-2xl border text-left transition relative flex flex-col justify-between min-h-[124px] ${
                        t.status === 'occupied'
                          ? 'bg-[#E7FBFC] border-[#12DAE5] shadow-sm shadow-[#12DAE5]/15'
                          : t.status === 'merged'
                          ? 'bg-amber-50/70 border-amber-300'
                          : 'bg-white border-slate-200 hover:border-[#12DAE5] hover:shadow-xs'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1">
                        <div>
                          <div className="font-extrabold text-sm text-slate-900">{t.label}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                            <Users className="w-3 h-3" /> {t.capacity} kursi
                          </div>
                        </div>
                        <span
                          className={`w-2.5 h-2.5 rounded-full mt-1 ${
                            t.status === 'occupied'
                              ? 'bg-[#12DAE5]'
                              : t.status === 'merged'
                              ? 'bg-amber-400'
                              : 'bg-emerald-400'
                          }`}
                        />
                      </div>

                      <div className="mt-3 pt-2 border-t border-slate-200/60">
                        {t.status === 'occupied' && t.current_order ? (
                          <div>
                            <div className="text-[11px] font-bold text-slate-800 truncate">
                              {t.current_order.customer_name}
                            </div>
                            <div className="font-mono-num text-xs font-extrabold text-[#088c94]">
                              {formatRp(t.current_order.grand_total)}
                            </div>
                            {t.merged_children.length > 0 && (
                              <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                                +{t.merged_children.map((c) => c.label).join(', ')}
                              </div>
                            )}
                          </div>
                        ) : t.status === 'merged' ? (
                          <div className="text-[11px] font-bold text-amber-700">
                            Gabung ke {parent?.label || 'Meja Utama'}
                          </div>
                        ) : (
                          <div className="text-[11px] font-semibold text-emerald-600">Tersedia</div>
                        )}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        ))}
      </div>

      {/* Selected Table Action Modal */}
      {selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#E7FBFC] text-[#099ca5] flex items-center justify-center">
                  <UtensilsCrossed className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-900 text-sm">{selectedTable.label}</h3>
                  <p className="text-xs text-slate-500">
                    {selectedTable.area} • Kapasitas {selectedTable.capacity} orang
                  </p>
                </div>
              </div>
              <button onClick={() => setSelectedTable(null)} className="p-1.5 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {selectedTable.status === 'available' && (
                <>
                  <p className="text-xs text-slate-600">Meja ini sedang kosong dan siap menerima tamu.</p>
                  <button
                    onClick={() => onStartNewOrderAtTable(selectedTable.id)}
                    className="w-full py-3 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 font-extrabold text-sm shadow-sm"
                  >
                    + Buat Pesanan di {selectedTable.label}
                  </button>
                  {user.role === 'owner' && (
                    <button
                      onClick={() => handleDeleteTable(selectedTable.id)}
                      className="w-full py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold flex items-center justify-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Hapus Meja
                    </button>
                  )}
                </>
              )}

              {selectedTable.status === 'merged' && (
                <>
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                    Meja ini sedang digabung dengan{' '}
                    <strong>
                      {tables.find((t) => t.id === selectedTable.merged_into_table_id)?.label}
                    </strong>
                    .
                  </div>
                  <button
                    onClick={() => handleUnmerge(selectedTable.id)}
                    className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-2"
                  >
                    <Split className="w-4 h-4" />
                    Pisahkan Meja Ini (Unmerge)
                  </button>
                </>
              )}

              {selectedTable.status === 'occupied' && selectedTable.current_order && (
                <>
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Invoice Open Bill</span>
                      <span className="font-mono-num font-bold">
                        {selectedTable.current_order.invoice_number}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Pelanggan</span>
                      <span className="font-bold">
                        {selectedTable.current_order.customer_name} ({selectedTable.current_order.guest_count}p)
                      </span>
                    </div>
                    {selectedTable.merged_children.length > 0 && (
                      <div className="flex justify-between text-amber-700 font-semibold">
                        <span>Meja Tergabung</span>
                        <span>{selectedTable.merged_children.map((c) => c.label).join(', ')}</span>
                      </div>
                    )}
                    <div className="border-t border-slate-200 pt-2 max-h-36 overflow-y-auto space-y-1">
                      {selectedTable.current_order.items.map((it) => (
                        <div key={it.id} className="flex justify-between">
                          <span>
                            {it.quantity}x {it.product_name}
                          </span>
                          <span className="font-mono-num font-semibold">{formatRp(it.line_total)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="border-t border-slate-200 pt-2 flex justify-between font-extrabold text-sm">
                      <span>Total Tagihan</span>
                      <span className="font-mono-num text-[#088c94]">
                        {formatRp(selectedTable.current_order.grand_total)}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      onClick={() => onOpenOrderInPos(selectedTable.current_order!)}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5"
                    >
                      <Edit className="w-3.5 h-3.5 text-[#099ca5]" />
                      Tambah / Edit Item
                    </button>
                    <button
                      onClick={() => {
                        setPayOrder(selectedTable.current_order);
                        setCashReceived(selectedTable.current_order!.grand_total);
                        setPayMethod('tunai');
                      }}
                      className="py-2.5 px-3 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Bayar Bill
                    </button>
                    <button
                      onClick={() => {
                        setMoveTargetId('');
                        setShowMoveModal(true);
                      }}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      Pindah Meja
                    </button>
                    <button
                      onClick={() => {
                        setMergePrimaryId(selectedTable.id);
                        setMergeSecondaryIds([]);
                        setShowMergeModal(true);
                      }}
                      className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"
                    >
                      <Combine className="w-3.5 h-3.5" />
                      Gabung Meja
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setReceiptOrder(selectedTable.current_order)}
                      className="flex-1 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-slate-700 flex items-center justify-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5" /> Cetak Tagihan / Dapur
                    </button>
                    {selectedTable.merged_children.length > 0 && (
                      <button
                        onClick={() => handleUnmerge(selectedTable.id)}
                        className="py-2 px-3 rounded-xl bg-amber-100 hover:bg-amber-200 text-xs font-bold text-amber-800 flex items-center gap-1"
                      >
                        <Split className="w-3.5 h-3.5" /> Pisah
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Move Table Modal */}
      {showMoveModal && selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleMoveTable}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-6 space-y-4"
          >
            <h3 className="font-extrabold text-slate-900">Pindah Meja</h3>
            <p className="text-xs text-slate-500">
              Pindahkan pesanan dari <strong>{selectedTable.label}</strong> ke meja kosong:
            </p>
            <select
              required
              value={moveTargetId}
              onChange={(e) => setMoveTargetId(Number(e.target.value))}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm"
            >
              <option value="">-- Pilih Meja Tujuan --</option>
              {availableTables.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label} ({t.area} • {t.capacity} kursi)
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMoveModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
              >
                Pindahkan Sekarang
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Merge Table Modal */}
      {showMergeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleMergeTables}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">Gabung Meja (Merge Table)</h3>
              <button type="button" onClick={() => setShowMergeModal(false)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500">
              Anda dapat menggabungkan meja kosong untuk tambahan kursi, atau menggabungkan dua meja terisi menjadi 1 invoice.
            </p>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Meja Utama (Tujuan Bill)</label>
              <select
                required
                value={mergePrimaryId}
                onChange={(e) => {
                  const id = Number(e.target.value);
                  setMergePrimaryId(id);
                  setMergeSecondaryIds((prev) => prev.filter((x) => x !== id));
                }}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold"
              >
                <option value="">-- Pilih Meja Utama --</option>
                {tables
                  .filter((t) => t.status !== 'merged')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label} ({t.status === 'occupied' ? 'Terisi' : 'Kosong'})
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Pilih Meja yang Digabung ke Meja Utama
              </label>
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                {tables
                  .filter((t) => t.status !== 'merged' && t.id !== Number(mergePrimaryId))
                  .map((t) => {
                    const checked = mergeSecondaryIds.includes(t.id);
                    return (
                      <label
                        key={t.id}
                        className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs cursor-pointer ${
                          checked ? 'border-[#12DAE5] bg-[#E7FBFC] font-bold' : 'border-slate-200'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() =>
                            setMergeSecondaryIds((prev) =>
                              checked ? prev.filter((x) => x !== t.id) : [...prev, t.id]
                            )
                          }
                        />
                        <span>
                          {t.label}{' '}
                          <span className="text-[10px] text-slate-500">
                            ({t.status === 'occupied' ? 'Terisi' : 'Kosong'})
                          </span>
                        </span>
                      </label>
                    );
                  })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowMergeModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={!mergePrimaryId || mergeSecondaryIds.length === 0}
                className="px-4 py-2 rounded-xl bg-[#12DAE5] disabled:opacity-40 text-slate-950 text-xs font-extrabold"
              >
                Gabungkan Meja
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Quick Pay Modal for Occupied Table */}
      {payOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleQuickPay}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-slate-900">Bayar {payOrder.table_label}</h3>
              <button type="button" onClick={() => setPayOrder(null)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-[#E7FBFC] text-center">
              <div className="text-[11px] font-bold text-[#088c94]">{payOrder.invoice_number}</div>
              <div className="font-mono-num text-2xl font-extrabold text-slate-900">
                {formatRp(payOrder.grand_total)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPayMethod('tunai')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  payMethod === 'tunai' ? 'border-[#12DAE5] bg-[#E7FBFC]' : 'border-slate-200'
                }`}
              >
                Tunai
              </button>
              <button
                type="button"
                onClick={() => setPayMethod('qris')}
                className={`py-2 rounded-xl border text-xs font-bold ${
                  payMethod === 'qris' ? 'border-[#12DAE5] bg-[#E7FBFC]' : 'border-slate-200'
                }`}
              >
                QRIS
              </button>
            </div>
            {payMethod === 'tunai' && (
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tunai Diterima</label>
                <input
                  type="number"
                  value={cashReceived}
                  onChange={(e) => setCashReceived(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num font-bold text-sm"
                />
                {cashReceived >= payOrder.grand_total && (
                  <div className="text-xs font-bold text-emerald-600 mt-1 font-mono-num">
                    Kembalian: {formatRp(cashReceived - payOrder.grand_total)}
                  </div>
                )}
              </div>
            )}
            <button
              type="submit"
              disabled={payMethod === 'tunai' && cashReceived < payOrder.grand_total}
              className="w-full py-2.5 rounded-xl bg-[#12DAE5] disabled:opacity-40 text-slate-950 font-extrabold text-sm"
            >
              Selesaikan & Cetak Invoice
            </button>
          </form>
        </div>
      )}

      {/* Add Table Modal */}
      {showAddTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleCreateTable}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-sm p-6 space-y-4"
          >
            <h3 className="font-extrabold text-slate-900">Tambah Meja Baru</h3>
            <div className="space-y-3 text-xs">
              <input
                required
                placeholder="Kode Meja (misal: T11)"
                value={newTableNum}
                onChange={(e) => setNewTableNum(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                required
                placeholder="Label Meja (misal: Meja 11)"
                value={newTableLabel}
                onChange={(e) => setNewTableLabel(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <select
                value={newTableArea}
                onChange={(e) => setNewTableArea(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              >
                <option value="Indoor">Indoor</option>
                <option value="Outdoor">Outdoor</option>
                <option value="VIP">VIP</option>
              </select>
              <input
                type="number"
                min={1}
                value={newTableCap}
                onChange={(e) => setNewTableCap(Number(e.target.value))}
                placeholder="Kapasitas Kursi"
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddTable(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
              >
                Simpan
              </button>
            </div>
          </form>
        </div>
      )}

      {receiptOrder && (
        <ReceiptModal
          order={receiptOrder}
          settings={settings}
          onClose={() => setReceiptOrder(null)}
        />
      )}
    </div>
  );
};
