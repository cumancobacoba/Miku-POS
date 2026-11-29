import React, { useEffect, useState } from 'react';
import { Plus, Edit3, Trash2, Check, X, Layers, Sliders, Package } from 'lucide-react';
import { api } from '../lib/api';
import { formatRp } from '../lib/format';
import { Category, ModifierGroup, Product } from '../types';

interface CatalogPageProps {
  onNotify: (msg: string, type?: 'success' | 'error') => void;
}

export const CatalogPage: React.FC<CatalogPageProps> = ({ onNotify }) => {
  const [tab, setTab] = useState<'products' | 'categories' | 'modifiers'>('products');
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [modifiers, setModifiers] = useState<ModifierGroup[]>([]);

  // Product Form Modal
  const [showProdModal, setShowProdModal] = useState(false);
  const [editProd, setEditProd] = useState<Product | null>(null);
  const [prodForm, setProdForm] = useState({
    category_id: 0,
    sku: '',
    name: '',
    description: '',
    price: 0,
    cost_price: 0,
    stock: 50,
    track_stock: true,
    image_emoji: '🌶️',
    is_available: true,
    modifier_group_ids: [] as number[],
  });

  // Category Form
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState('🍜');
  const [editCat, setEditCat] = useState<Category | null>(null);

  // Modifier Form
  const [showModModal, setShowModModal] = useState(false);
  const [editMod, setEditMod] = useState<ModifierGroup | null>(null);
  const [modForm, setModForm] = useState({
    name: '',
    selection_type: 'single' as 'single' | 'multiple',
    required: false,
    max_select: 5,
    options: [{ name: '', price_delta: 0 }],
  });

  const loadCatalog = async () => {
    const data = await api<{
      categories: Category[];
      products: Product[];
      modifier_groups: ModifierGroup[];
    }>('/catalog/full');
    setCategories(data.categories);
    setProducts(data.products);
    setModifiers(data.modifier_groups);
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const openNewProduct = () => {
    setEditProd(null);
    setProdForm({
      category_id: categories[0]?.id || 0,
      sku: `MK-${String(products.length + 1).padStart(3, '0')}`,
      name: '',
      description: '',
      price: 18000,
      cost_price: 8000,
      stock: 50,
      track_stock: true,
      image_emoji: '🌶️',
      is_available: true,
      modifier_group_ids: [],
    });
    setShowProdModal(true);
  };

  const openEditProduct = (p: Product) => {
    setEditProd(p);
    setProdForm({
      category_id: p.category_id,
      sku: p.sku,
      name: p.name,
      description: p.description,
      price: p.price,
      cost_price: p.cost_price,
      stock: p.stock,
      track_stock: p.track_stock,
      image_emoji: p.image_emoji,
      is_available: p.is_available,
      modifier_group_ids: p.modifier_group_ids,
    });
    setShowProdModal(true);
  };

  const saveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editProd) {
        await api(`/catalog/products/${editProd.id}`, {
          method: 'PUT',
          body: JSON.stringify(prodForm),
        });
        onNotify('Produk diperbarui.', 'success');
      } else {
        await api('/catalog/products', {
          method: 'POST',
          body: JSON.stringify(prodForm),
        });
        onNotify('Produk baru ditambahkan.', 'success');
      }
      setShowProdModal(false);
      loadCatalog();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const deleteProduct = async (id: number) => {
    if (!confirm('Hapus produk ini?')) return;
    try {
      await api(`/catalog/products/${id}`, { method: 'DELETE' });
      loadCatalog();
      onNotify('Produk dihapus.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const toggleProductAvail = async (p: Product) => {
    await api(`/catalog/products/${p.id}/toggle`, { method: 'PATCH' });
    loadCatalog();
  };

  const saveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editCat) {
        await api(`/catalog/categories/${editCat.id}`, {
          method: 'PUT',
          body: JSON.stringify({ name: catName, icon: catIcon }),
        });
        onNotify('Kategori diperbarui.', 'success');
      } else {
        await api('/catalog/categories', {
          method: 'POST',
          body: JSON.stringify({ name: catName, icon: catIcon, sort_order: categories.length + 1 }),
        });
        onNotify('Kategori ditambahkan.', 'success');
      }
      setCatName('');
      setCatIcon('🍜');
      setEditCat(null);
      loadCatalog();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const deleteCategory = async (id: number) => {
    try {
      await api(`/catalog/categories/${id}`, { method: 'DELETE' });
      loadCatalog();
      onNotify('Kategori dihapus.', 'success');
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const openNewMod = () => {
    setEditMod(null);
    setModForm({
      name: '',
      selection_type: 'multiple',
      required: false,
      max_select: 5,
      options: [{ name: '', price_delta: 0 }],
    });
    setShowModModal(true);
  };

  const openEditMod = (g: ModifierGroup) => {
    setEditMod(g);
    setModForm({
      name: g.name,
      selection_type: g.selection_type,
      required: g.required,
      max_select: g.max_select,
      options: g.options.map((o) => ({ name: o.name, price_delta: o.price_delta })),
    });
    setShowModModal(true);
  };

  const saveModifier = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editMod) {
        await api(`/catalog/modifiers/${editMod.id}`, {
          method: 'PUT',
          body: JSON.stringify(modForm),
        });
        onNotify('Modifier diperbarui.', 'success');
      } else {
        await api('/catalog/modifiers', {
          method: 'POST',
          body: JSON.stringify(modForm),
        });
        onNotify('Modifier baru dibuat.', 'success');
      }
      setShowModModal(false);
      loadCatalog();
    } catch (err: any) {
      onNotify(err.message, 'error');
    }
  };

  const deleteModifier = async (id: number) => {
    if (!confirm('Hapus grup modifier ini?')) return;
    await api(`/catalog/modifiers/${id}`, { method: 'DELETE' });
    loadCatalog();
    onNotify('Modifier dihapus.', 'success');
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">Menu, Kategori & Modifier Miku</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Atur produk yang dijual, kategori menu, serta level pedas dan add-on topping.
          </p>
        </div>
        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
          <button
            onClick={() => setTab('products')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'products' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Package className="w-3.5 h-3.5 text-[#099ca5]" /> Produk ({products.length})
          </button>
          <button
            onClick={() => setTab('categories')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'categories' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Layers className="w-3.5 h-3.5 text-[#099ca5]" /> Kategori ({categories.length})
          </button>
          <button
            onClick={() => setTab('modifiers')}
            className={`px-3.5 py-2 rounded-lg text-xs font-bold flex items-center gap-1.5 transition ${
              tab === 'modifiers' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-500'
            }`}
          >
            <Sliders className="w-3.5 h-3.5 text-[#099ca5]" /> Modifier ({modifiers.length})
          </button>
        </div>
      </div>

      {/* PRODUCTS TAB */}
      {tab === 'products' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openNewProduct}
              className="px-4 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
            >
              <Plus className="w-4 h-4" /> Tambah Produk
            </button>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase text-[11px] font-bold">
                  <tr>
                    <th className="px-4 py-3">Produk</th>
                    <th className="px-4 py-3">Kategori</th>
                    <th className="px-4 py-3 text-right">Harga Jual</th>
                    <th className="px-4 py-3 text-right">HPP / Modal</th>
                    <th className="px-4 py-3 text-center">Stok</th>
                    <th className="px-4 py-3">Modifier</th>
                    <th className="px-4 py-3 text-center">Status</th>
                    <th className="px-4 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {products.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="text-xl">{p.image_emoji}</span>
                          <div>
                            <div className="font-bold text-slate-900">{p.name}</div>
                            <div className="text-[10px] font-mono-num text-slate-400">{p.sku}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600 font-medium">{p.category_name}</td>
                      <td className="px-4 py-3 text-right font-mono-num font-bold text-slate-900">
                        {formatRp(p.price)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono-num text-slate-500">
                        {formatRp(p.cost_price)}
                      </td>
                      <td className="px-4 py-3 text-center font-mono-num">
                        {p.track_stock ? (
                          <span className={p.stock <= 15 ? 'text-amber-600 font-bold' : 'text-slate-700'}>
                            {p.stock}
                          </span>
                        ) : (
                          <span className="text-slate-400">∞</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {p.modifier_groups.map((g) => (
                            <span
                              key={g.id}
                              className="px-2 py-0.5 rounded-full bg-[#E7FBFC] text-[#088c94] text-[10px] font-semibold"
                            >
                              {g.name}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <button
                          onClick={() => toggleProductAvail(p)}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold ${
                            p.is_available
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-rose-50 text-rose-600'
                          }`}
                        >
                          {p.is_available ? 'Tersedia' : 'Sold Out'}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => openEditProduct(p)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => deleteProduct(p.id)}
                            className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* CATEGORIES TAB */}
      {tab === 'categories' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <form
            onSubmit={saveCategory}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4 h-fit"
          >
            <h3 className="font-bold text-sm text-slate-900">
              {editCat ? 'Edit Kategori' : 'Tambah Kategori Baru'}
            </h3>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Icon Emoji</label>
              <input
                value={catIcon}
                onChange={(e) => setCatIcon(e.target.value)}
                className="w-24 px-3 py-2 rounded-xl border border-slate-200 text-center text-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Nama Kategori</label>
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Misal: Mie Pedas"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs"
              />
            </div>
            <div className="flex gap-2">
              {editCat && (
                <button
                  type="button"
                  onClick={() => {
                    setEditCat(null);
                    setCatName('');
                    setCatIcon('🍜');
                  }}
                  className="px-3 py-2 rounded-xl border border-slate-200 text-xs font-bold"
                >
                  Batal
                </button>
              )}
              <button
                type="submit"
                className="flex-1 py-2.5 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
              >
                {editCat ? 'Simpan Perubahan' : 'Tambah Kategori'}
              </button>
            </div>
          </form>

          <div className="md:col-span-2 bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
            {categories.map((c) => (
              <div key={c.id} className="px-5 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{c.icon}</span>
                  <div>
                    <div className="font-bold text-sm text-slate-900">{c.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {products.filter((p) => p.category_id === c.id).length} produk
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditCat(c);
                      setCatName(c.name);
                      setCatIcon(c.icon);
                    }}
                    className="p-2 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => deleteCategory(c.id)}
                    className="p-2 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* MODIFIERS TAB */}
      {tab === 'modifiers' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openNewMod}
              className="px-4 py-2.5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" /> Buat Grup Modifier / Level
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {modifiers.map((g) => (
              <div key={g.id} className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="font-extrabold text-sm text-slate-900">{g.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {g.selection_type === 'single' ? 'Pilih 1' : `Multi pilih (maks ${g.max_select})`} •{' '}
                      {g.required ? 'Wajib' : 'Opsional'}
                    </div>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      onClick={() => openEditMod(g)}
                      className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => deleteModifier(g.id)}
                      className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {g.options.map((o) => (
                    <div key={o.id} className="py-1.5 flex justify-between text-xs">
                      <span className="text-slate-700 font-medium">{o.name}</span>
                      <span className="font-mono-num text-slate-500">
                        {o.price_delta > 0 ? `+${formatRp(o.price_delta)}` : 'Gratis'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Product Modal */}
      {showProdModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={saveProduct}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900">
                {editProd ? 'Edit Produk' : 'Tambah Produk Baru'}
              </h3>
              <button type="button" onClick={() => setShowProdModal(false)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div className="grid grid-cols-4 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Emoji</label>
                  <input
                    value={prodForm.image_emoji}
                    onChange={(e) => setProdForm({ ...prodForm, image_emoji: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 text-center text-lg"
                  />
                </div>
                <div className="col-span-3">
                  <label className="block font-bold text-slate-700 mb-1">Nama Produk</label>
                  <input
                    required
                    value={prodForm.name}
                    onChange={(e) => setProdForm({ ...prodForm, name: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-200"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Kategori</label>
                  <select
                    value={prodForm.category_id}
                    onChange={(e) => setProdForm({ ...prodForm, category_id: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.icon} {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">SKU</label>
                  <input
                    required
                    value={prodForm.sku}
                    onChange={(e) => setProdForm({ ...prodForm, sku: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Harga Jual (Rp)</label>
                  <input
                    type="number"
                    required
                    value={prodForm.price}
                    onChange={(e) => setProdForm({ ...prodForm, price: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">HPP Modal (Rp)</label>
                  <input
                    type="number"
                    value={prodForm.cost_price}
                    onChange={(e) => setProdForm({ ...prodForm, cost_price: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Stok</label>
                  <input
                    type="number"
                    value={prodForm.stock}
                    onChange={(e) => setProdForm({ ...prodForm, stock: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                  />
                </div>
              </div>

              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={prodForm.track_stock}
                    onChange={(e) => setProdForm({ ...prodForm, track_stock: e.target.checked })}
                  />
                  Kurangi stok otomatis saat terjual
                </label>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Deskripsi Singkat</label>
                <input
                  value={prodForm.description}
                  onChange={(e) => setProdForm({ ...prodForm, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-2">Terapkan Modifier (Level / Add-on)</label>
                <div className="grid grid-cols-2 gap-2">
                  {modifiers.map((g) => {
                    const checked = prodForm.modifier_group_ids.includes(g.id);
                    return (
                      <button
                        type="button"
                        key={g.id}
                        onClick={() =>
                          setProdForm((prev) => ({
                            ...prev,
                            modifier_group_ids: checked
                              ? prev.modifier_group_ids.filter((id) => id !== g.id)
                              : [...prev.modifier_group_ids, g.id],
                          }))
                        }
                        className={`p-2.5 rounded-xl border text-left flex items-center gap-2 ${
                          checked ? 'border-[#12DAE5] bg-[#E7FBFC] font-bold' : 'border-slate-200'
                        }`}
                      >
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center border ${
                            checked ? 'bg-[#12DAE5] border-[#12DAE5]' : 'border-slate-300'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3" />}
                        </span>
                        <span>{g.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowProdModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
              >
                Simpan Produk
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modifier Group Modal */}
      {showModModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
          <form
            onSubmit={saveModifier}
            className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-900">
                {editMod ? 'Edit Grup Modifier' : 'Buat Grup Modifier'}
              </h3>
              <button type="button" onClick={() => setShowModModal(false)} className="p-1 rounded-lg hover:bg-slate-100">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 overflow-y-auto space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Nama Grup</label>
                <input
                  required
                  value={modForm.name}
                  onChange={(e) => setModForm({ ...modForm, name: e.target.value })}
                  placeholder="Misal: Level Pedas / Topping Ekstra"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Tipe Pilihan</label>
                  <select
                    value={modForm.selection_type}
                    onChange={(e) =>
                      setModForm({ ...modForm, selection_type: e.target.value as 'single' | 'multiple' })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-200"
                  >
                    <option value="single">Single (Pilih 1)</option>
                    <option value="multiple">Multiple (Bisa Banyak)</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 font-bold">
                    <input
                      type="checkbox"
                      checked={modForm.required}
                      onChange={(e) => setModForm({ ...modForm, required: e.target.checked })}
                    />
                    Wajib diisi kasir
                  </label>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-slate-700">Daftar Pilihan / Opsi</label>
                  <button
                    type="button"
                    onClick={() =>
                      setModForm((p) => ({ ...p, options: [...p.options, { name: '', price_delta: 0 }] }))
                    }
                    className="text-[#099ca5] font-bold hover:underline"
                  >
                    + Tambah Opsi
                  </button>
                </div>
                {modForm.options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      required
                      placeholder="Nama opsi (misal: Level 5)"
                      value={opt.name}
                      onChange={(e) => {
                        const copy = [...modForm.options];
                        copy[idx].name = e.target.value;
                        setModForm({ ...modForm, options: copy });
                      }}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-200"
                    />
                    <input
                      type="number"
                      placeholder="+Harga"
                      value={opt.price_delta}
                      onChange={(e) => {
                        const copy = [...modForm.options];
                        copy[idx].price_delta = Number(e.target.value);
                        setModForm({ ...modForm, options: copy });
                      }}
                      className="w-28 px-3 py-2 rounded-xl border border-slate-200 font-mono-num"
                    />
                    {modForm.options.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setModForm((p) => ({
                            ...p,
                            options: p.options.filter((_, i) => i !== idx),
                          }))
                        }
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
            <div className="px-6 py-4 border-t border-slate-100 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModModal(false)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-[#12DAE5] text-slate-950 text-xs font-extrabold"
              >
                Simpan Modifier
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
