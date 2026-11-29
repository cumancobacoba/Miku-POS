import React, { useEffect, useState } from 'react';
import { Plus, Truck, PackagePlus, Trash2, CheckCircle, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatRp, todayISO } from '../lib/format';
import { Product, Purchase, PurchaseItem, Supplier } from '../types';

interface PurchasingPageProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const PurchasingPage: React.FC<PurchasingPageProps> = ({ onNotify }) => {
  const [tab, setTab] = useState<'purchases' | 'suppliers'>('purchases');
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // New Purchase Modal
  const [showPurchModal, setShowPurchModal] = useState(false);
  const [purchForm, setPurchForm] = useState({
    supplier_id: '' as number | '',
    purchase_date: todayISO(),
    supplier_invoice_no: '',
    payment_status: 'lunas' as 'lunas' | 'tempo',
    notes: '',
    items: [{ product_id: null as number | null, item_name: '', qty: 1, unit: 'kg', unit_cost: 0, total_cost: 0 }] as PurchaseItem[],
  });

  // New Supplier Form
  const [supForm, setSupForm] = useState({
    name: '',
    contact_person: '',
    phone: '',
    address: '',
    category: 'Bahan Baku',
    notes: '',
  });

  const loadAll = async () => {
    const [pRes, sRes, catRes] = await Promise.all([
      api<{ purchases: Purchase[] }>('/inventory/purchases'),
      api<{ suppliers: Supplier[] }>('/inventory/suppliers'),
      api<{ products: Product[] }>('/catalog/full'),
    ]);
    setPurchases(pRes.purchases);
    setSuppliers(sRes.suppliers);
    setProducts(catRes.products);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const addPurchaseItemRow = () => {
    setPurchForm((prev) => ({
      ...prev,
      items: [...prev.items, { product_id: null, item_name: '', qty: 1, unit: 'pcs', unit_cost: 0, total_cost: 0 }],
    }));
  };

  const updatePurchaseItem = (idx: number, patch: Partial<PurchaseItem>) => {
    setPurchForm((prev) => {
      const copy = [...prev.items];
      const next = { ...copy[idx], ...patch };
      next.total_cost = Math.round((Number(next.qty) || 0) * (Number(next.unit_cost) || 0));
      copy[idx] = next;
      return { ...prev, items: copy };
    });
  };

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/inventory/purchases', {
        method: 'POST',
        body: JSON.stringify({
          ...purchForm,
          supplier_id: purchForm.supplier_id || null,
        }),
      });
      setShowPurchModal(false);
      setPurchForm({
        supplier_id: '',
        purchase_date: todayISO(),
        supplier_invoice_no: '',
        payment_status: 'lunas',
        notes: '',
        items: [{ product_id: null, item_name: '', qty: 1, unit: 'kg', unit_cost: 0, total_cost: 0 }],
      });
      await loadAll();
      onNotify('Pembelian berhasil dicatat & stok diperbarui!', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const markLunas = async (id: number) => {
    await api(`/inventory/purchases/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ payment_status: 'lunas' }),
    });
    loadAll();
    onNotify('Status pembelian diubah ke Lunas.', 'success');
  };

  const handleCreateSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/inventory/suppliers', {
        method: 'POST',
        body: JSON.stringify(supForm),
      });
      setSupForm({ name: '', contact_person: '', phone: '', address: '', category: 'Bahan Baku', notes: '' });
      loadAll();
      onNotify('Supplier baru ditambahkan.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const handleDeleteSupplier = async (id: number) => {
    if (!confirm('Hapus supplier ini?')) return;
    await api(`/inventory/suppliers/${id}`, { method: 'DELETE' });
    loadAll();
  };

  const totalDraft = purchForm.items.reduce((s, it) => s + (it.total_cost || 0), 0);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Pembelian Stok & Supplier</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Catat pembelian bahan baku dari supplier dan kelola daftar supplier restoran Miku.
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => setTab('purchases')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'purchases' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <PackagePlus className="w-3.5 h-3.5 text-[#099ca5]" /> Catatan Pembelian ({purchases.length})
          </button>
          <button
            onClick={() => setTab('suppliers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'suppliers' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Truck className="w-3.5 h-3.5 text-[#099ca5]" /> Daftar Supplier ({suppliers.length})
          </button>
        </div>
      </div>

      {tab === 'purchases' ? (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={() => setShowPurchModal(true)}
              className="px-4 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" /> Catat Pembelian Baru
            </button>
          </div>

          <div className="space-y-3">
            {purchases.map((p) => (
              <div key={p.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono-num font-extrabold text-sm text-slate-900">
                        {p.purchase_number}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          p.payment_status === 'lunas'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {p.payment_status}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Supplier: <strong className="text-slate-800">{p.supplier_name}</strong> • Tanggal:{' '}
                      {p.purchase_date} {p.supplier_invoice_no ? `• Nota: ${p.supplier_invoice_no}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <div className="text-[11px] text-slate-400">Total Pembelian</div>
                      <div className="font-mono-num font-extrabold text-base text-[#088c94]">
                        {formatRp(p.total_amount)}
                      </div>
                    </div>
                    {p.payment_status === 'tempo' && (
                      <button
                        onClick={() => markLunas(p.id)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 text-xs font-bold flex items-center gap-1"
                      >
                        <CheckCircle className="w-3.5 h-3.5" /> Tandai Lunas
                      </button>
                    )}
                  </div>
                </div>

                <div className="bg-slate-50 rounded-xl p-3 divide-y divide-slate-200/70 text-xs">
                  {p.items.map((it, i) => (
                    <div key={i} className="py-1.5 flex justify-between">
                      <span className="font-medium text-slate-800">
                        {it.item_name} — <span className="font-mono-num">{it.qty} {it.unit}</span> @{' '}
                        {formatRp(it.unit_cost)}
                      </span>
                      <span className="font-mono-num font-bold">{formatRp(it.total_cost)}</span>
                    </div>
                  ))}
                </div>
                {p.notes && <div className="text-[11px] text-slate-500 italic">Catatan: {p.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleCreateSupplier}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5 h-fit text-xs"
          >
            <h3 className="font-extrabold text-sm text-slate-900">Tambah Supplier Baru</h3>
            <input
              required
              placeholder="Nama Supplier (misal: CV Mie Segar)"
              value={supForm.name}
              onChange={(e) => setSupForm({ ...supForm, name: e.target.value })}
              className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                placeholder="Nama Kontak (PIC)"
                value={supForm.contact_person}
                onChange={(e) => setSupForm({ ...supForm, contact_person: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
              <input
                placeholder="No. HP / WhatsApp"
                value={supForm.phone}
                onChange={(e) => setSupForm({ ...supForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>
            <input
              placeholder="Kategori (Mie, Bumbu & Cabai, Dimsum, Kemasan)"
              value={supForm.category}
              onChange={(e) => setSupForm({ ...supForm, category: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <input
              placeholder="Alamat Supplier"
              value={supForm.address}
              onChange={(e) => setSupForm({ ...supForm, address: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <textarea
              placeholder="Catatan tambahan..."
              value={supForm.notes}
              onChange={(e) => setSupForm({ ...supForm, notes: e.target.value })}
              rows={2}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
            <button
              type="submit"
              className="w-full py-2.5 rounded-xl bg-[#12DAE5] text-slate-950 font-extrabold"
            >
              Simpan Supplier
            </button>
          </form>

          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4 h-fit">
            {suppliers.map((s) => (
              <div key={s.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#E7FBFC] text-[#088c94]">
                      {s.category}
                    </span>
                    <h4 className="font-extrabold text-sm text-slate-900 mt-1.5">{s.name}</h4>
                  </div>
                  <button
                    onClick={() => handleDeleteSupplier(s.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="text-xs text-slate-600 space-y-0.5">
                  <div>PIC: {s.contact_person || '-'} • {s.phone || '-'}</div>
                  <div className="text-slate-400">{s.address || '-'}</div>
                </div>
                {s.notes && <div className="text-[11px] italic text-slate-500 pt-1">{s.notes}</div>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* New Purchase Modal */}
      {showPurchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={handleSavePurchase}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900">Catat Pembelian / Restock</h3>
              <button type="button" onClick={() => setShowPurchModal(false)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Supplier</label>
                  <select
                    value={purchForm.supplier_id}
                    onChange={(e) =>
                      setPurchForm({ ...purchForm, supplier_id: e.target.value ? Number(e.target.value) : '' })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="">-- Supplier Umum / Pasar --</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tanggal Pembelian</label>
                  <input
                    type="date"
                    value={purchForm.purchase_date}
                    onChange={(e) => setPurchForm({ ...purchForm, purchase_date: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">No. Nota Supplier</label>
                  <input
                    placeholder="INV-SUP-001"
                    value={purchForm.supplier_invoice_no}
                    onChange={(e) => setPurchForm({ ...purchForm, supplier_invoice_no: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Status Pembayaran</label>
                  <select
                    value={purchForm.payment_status}
                    onChange={(e) =>
                      setPurchForm({ ...purchForm, payment_status: e.target.value as 'lunas' | 'tempo' })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="lunas">Lunas</option>
                    <option value="tempo">Tempo / Hutang</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Daftar Barang Dibeli</label>
                  <button
                    type="button"
                    onClick={addPurchaseItemRow}
                    className="text-[#099ca5] font-bold hover:underline"
                  >
                    + Tambah Baris
                  </button>
                </div>
                {purchForm.items.map((it, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center bg-slate-50 p-2.5 rounded-xl">
                    <div className="col-span-12 sm:col-span-4 space-y-1">
                      <select
                        value={it.product_id || ''}
                        onChange={(e) => {
                          const pid = e.target.value ? Number(e.target.value) : null;
                          const prod = products.find((p) => p.id === pid);
                          updatePurchaseItem(idx, {
                            product_id: pid,
                            item_name: prod ? prod.name : it.item_name,
                            unit_cost: prod ? prod.cost_price : it.unit_cost,
                          });
                        }}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px]"
                      >
                        <option value="">Bahan Manual (Non-menu)</option>
                        {products.map((p) => (
                          <option key={p.id} value={p.id}>
                            + Stok: {p.name}
                          </option>
                        ))}
                      </select>
                      <input
                        required
                        placeholder="Nama item / bahan"
                        value={it.item_name}
                        onChange={(e) => updatePurchaseItem(idx, { item_name: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="text-[10px] text-slate-500">Qty</label>
                      <input
                        type="number"
                        step="0.1"
                        min={0.1}
                        value={it.qty}
                        onChange={(e) => updatePurchaseItem(idx, { qty: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div className="col-span-3 sm:col-span-2">
                      <label className="text-[10px] text-slate-500">Satuan</label>
                      <input
                        value={it.unit}
                        onChange={(e) => updatePurchaseItem(idx, { unit: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white"
                      />
                    </div>
                    <div className="col-span-4 sm:col-span-3">
                      <label className="text-[10px] text-slate-500">Harga Satuan</label>
                      <input
                        type="number"
                        min={0}
                        value={it.unit_cost}
                        onChange={(e) => updatePurchaseItem(idx, { unit_cost: Number(e.target.value) })}
                        className="w-full px-2 py-1.5 rounded-lg border border-slate-200 bg-white font-mono-num"
                      />
                    </div>
                    <div className="col-span-2 sm:col-span-1 flex justify-end">
                      {purchForm.items.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPurchForm((p) => ({ ...p, items: p.items.filter((_, i) => i !== idx) }))
                          }
                          className="p-1.5 text-rose-500 hover:bg-rose-100 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <input
                placeholder="Catatan pembelian (opsional)"
                value={purchForm.notes}
                onChange={(e) => setPurchForm({ ...purchForm, notes: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200"
              />
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex items-center justify-between">
              <div className="text-xs">
                Total: <strong className="font-mono-num text-base text-[#088c94]">{formatRp(totalDraft)}</strong>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowPurchModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
                >
                  Simpan Pembelian
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
