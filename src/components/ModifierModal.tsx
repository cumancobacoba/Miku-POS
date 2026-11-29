import React, { useMemo, useState } from 'react';
import { X, Plus, Minus, Tag, Check } from 'lucide-react';
import { CartItem, DiscountType, Product, SelectedModifier } from '../types';
import { formatRp } from '../lib/format';

interface ModifierModalProps {
  product: Product;
  editingItem?: CartItem | null;
  onClose: () => void;
  onConfirm: (item: CartItem) => void;
}

export const ModifierModal: React.FC<ModifierModalProps> = ({
  product,
  editingItem,
  onClose,
  onConfirm,
}) => {
  const [quantity, setQuantity] = useState<number>(editingItem?.quantity || 1);
  const [notes, setNotes] = useState<string>(editingItem?.notes || '');
  const [discountType, setDiscountType] = useState<DiscountType>(editingItem?.discount_type || 'none');
  const [discountValue, setDiscountValue] = useState<number>(editingItem?.discount_value || 0);

  // Initialize selected modifiers by group id
  const [selectedByGroup, setSelectedByGroup] = useState<Record<number, SelectedModifier[]>>(() => {
    const initial: Record<number, SelectedModifier[]> = {};
    for (const grp of product.modifier_groups) {
      if (editingItem) {
        initial[grp.id] = editingItem.modifiers.filter((m) => m.group === grp.name);
      } else if (grp.required && grp.selection_type === 'single' && grp.options.length > 0) {
        const firstAvail = grp.options.find((o) => o.is_available) || grp.options[0];
        initial[grp.id] = [{ group: grp.name, name: firstAvail.name, price_delta: firstAvail.price_delta }];
      } else {
        initial[grp.id] = [];
      }
    }
    return initial;
  });

  const allSelectedModifiers = useMemo(
    () => Object.values(selectedByGroup).flat(),
    [selectedByGroup]
  );

  const modifiersTotal = useMemo(
    () => allSelectedModifiers.reduce((sum, m) => sum + m.price_delta, 0),
    [allSelectedModifiers]
  );

  const lineSubtotal = (product.price + modifiersTotal) * quantity;
  const discountAmount =
    discountType === 'percent'
      ? Math.round((lineSubtotal * Math.min(100, Math.max(0, discountValue))) / 100)
      : discountType === 'fixed'
      ? Math.min(lineSubtotal, Math.max(0, discountValue))
      : 0;
  const lineTotal = Math.max(0, lineSubtotal - discountAmount);

  const missingRequired = product.modifier_groups.some(
    (g) => g.required && (selectedByGroup[g.id]?.length || 0) === 0
  );

  const toggleOption = (groupId: number, groupName: string, selectionType: 'single' | 'multiple', maxSelect: number, optName: string, priceDelta: number) => {
    setSelectedByGroup((prev) => {
      const curr = prev[groupId] || [];
      const exists = curr.some((m) => m.name === optName);
      if (selectionType === 'single') {
        return {
          ...prev,
          [groupId]: exists ? curr : [{ group: groupName, name: optName, price_delta: priceDelta }],
        };
      }
      if (exists) {
        return { ...prev, [groupId]: curr.filter((m) => m.name !== optName) };
      }
      if (curr.length >= maxSelect) return prev;
      return {
        ...prev,
        [groupId]: [...curr, { group: groupName, name: optName, price_delta: priceDelta }],
      };
    });
  };

  const handleSubmit = () => {
    if (missingRequired) return;
    onConfirm({
      temp_id: editingItem?.temp_id || `${product.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      product_id: product.id,
      product_name: product.name,
      category_name: product.category_name,
      unit_price: product.price,
      modifiers: allSelectedModifiers,
      quantity,
      discount_type: discountType,
      discount_value: discountType === 'none' ? 0 : discountValue,
      notes: notes.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-xl flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between px-6 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-[#E7FBFC] border border-[#12DAE5]/30 flex items-center justify-center text-2xl">
              {product.image_emoji}
            </div>
            <div>
              <h3 className="font-bold text-slate-900 text-base">{product.name}</h3>
              <p className="text-xs text-slate-500 mt-0.5">{product.description}</p>
              <span className="inline-block mt-1 font-mono-num text-xs font-bold text-[#099ca5]">
                Base: {formatRp(product.price)}
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {product.modifier_groups.map((grp) => {
            const selected = selectedByGroup[grp.id] || [];
            return (
              <div key={grp.id}>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-sm text-slate-800">{grp.name}</span>
                    {grp.required ? (
                      <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#E7FBFC] text-[#088c94] border border-[#12DAE5]/40">
                        Wajib Pilih
                      </span>
                    ) : (
                      <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                        Opsional {grp.selection_type === 'multiple' ? `(Maks ${grp.max_select})` : ''}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {grp.options.map((opt) => {
                    const isSelected = selected.some((m) => m.name === opt.name);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={!opt.is_available}
                        onClick={() =>
                          toggleOption(
                            grp.id,
                            grp.name,
                            grp.selection_type,
                            grp.max_select,
                            opt.name,
                            opt.price_delta
                          )
                        }
                        className={`flex items-center justify-between px-3 py-2.5 rounded-xl border text-left text-xs transition ${
                          !opt.is_available
                            ? 'opacity-40 cursor-not-allowed bg-slate-50 border-slate-200'
                            : isSelected
                            ? 'border-[#12DAE5] bg-[#E7FBFC] text-slate-900 font-semibold shadow-2xs ring-1 ring-[#12DAE5]'
                            : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2 pr-2">
                          <span
                            className={`w-4 h-4 rounded-${
                              grp.selection_type === 'single' ? 'full' : 'md'
                            } border flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-[#12DAE5] border-[#12DAE5] text-slate-950'
                                : 'border-slate-300 bg-white'
                            }`}
                          >
                            {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                          <span>{opt.name}</span>
                        </div>
                        <span className="font-mono-num text-[11px] text-slate-500 shrink-0">
                          {opt.price_delta > 0 ? `+${formatRp(opt.price_delta)}` : 'Gratis'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {/* Per-item Discount */}
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
              <Tag className="w-3.5 h-3.5 text-[#099ca5]" />
              Diskon Khusus Item Ini
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {(['none', 'percent', 'fixed'] as DiscountType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setDiscountType(t);
                    if (t === 'none') setDiscountValue(0);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    discountType === t
                      ? 'bg-[#12DAE5] border-[#12DAE5] text-slate-950'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {t === 'none' ? 'Tanpa Diskon' : t === 'percent' ? 'Persen (%)' : 'Nominal (Rp)'}
                </button>
              ))}
              {discountType !== 'none' && (
                <input
                  type="number"
                  min={0}
                  max={discountType === 'percent' ? 100 : lineSubtotal}
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                  placeholder={discountType === 'percent' ? 'contoh: 10' : 'contoh: 5000'}
                  className="w-32 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono-num focus:outline-none focus:border-[#12DAE5]"
                />
              )}
            </div>
          </div>

          {/* Item Note */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">Catatan Dapur / Item</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Contoh: Tanpa daun bawang, pangsit dipisah..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:border-[#12DAE5] focus:ring-2 focus:ring-[#12DAE5]/20"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-100 bg-white rounded-b-2xl flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 bg-slate-100 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center font-mono-num font-bold text-sm">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              className="w-8 h-8 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            disabled={missingRequired}
            onClick={handleSubmit}
            className="flex-1 py-2.5 px-5 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] disabled:opacity-40 text-slate-950 font-bold text-sm shadow-sm transition flex items-center justify-between"
          >
            <span>{editingItem ? 'Simpan Perubahan' : 'Tambah ke Pesanan'}</span>
            <span className="font-mono-num">{formatRp(lineTotal)}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
