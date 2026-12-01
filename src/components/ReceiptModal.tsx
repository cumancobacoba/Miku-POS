import React, { useState } from 'react';
import { Printer, X, ChefHat, Receipt, ExternalLink } from 'lucide-react';
import { Order, SettingsMap } from '../types';
import { formatRp } from '../lib/format';
import { printReceipt } from '../lib/printReceipt';

interface ReceiptModalProps {
  order: Order;
  settings: SettingsMap;
  initialMode?: 'invoice' | 'kitchen';
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  order,
  settings,
  initialMode = 'invoice',
  onClose,
}) => {
  const [mode, setMode] = useState<'invoice' | 'kitchen'>(initialMode);
  const [paperWidth, setPaperWidth] = useState<'58mm' | '80mm'>('58mm');
  // const [paperWidth, setPaperWidth] = useState<'80mm' | '58mm'>('80mm');

  const handlePrint = () => {
    printReceipt(order, settings, mode, paperWidth);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg flex flex-col max-h-[92vh]">
        {/* Header Controls */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setMode('invoice')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                mode === 'invoice'
                  ? 'bg-[#12DAE5] text-slate-950 shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Receipt className="w-3.5 h-3.5" />
              Invoice Pelanggan
            </button>
            <button
              onClick={() => setMode('kitchen')}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                mode === 'kitchen'
                  ? 'bg-[#12DAE5] text-slate-950 shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <ChefHat className="w-3.5 h-3.5" />
              Struk Dapur (KOT)
            </button>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={paperWidth}
              onChange={(e) => setPaperWidth(e.target.value as '80mm' | '58mm')}
              className="text-xs border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-700"
            >
              <option value="58mm">Thermal 58mm</option>
              <option value="80mm">Thermal 80mm</option>
            </select>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Receipt Preview Area */}
        <div className="flex-1 overflow-y-auto bg-slate-50 p-6 flex justify-center">
          <div
            className="bg-white text-black shadow-sm border border-slate-200 rounded-lg p-5 text-xs leading-relaxed [&_*]:text-black"
            style={{
              width: paperWidth === '58mm' ? '240px' : '320px',
              fontFamily: "'Courier New', Courier, monospace",
              color: '#000000',
            }}
          >
            {mode === 'invoice' ? (
              <>
                <div className="text-center border-b border-dashed border-black pb-3 mb-3">
                  <div className="text-sm font-extrabold tracking-tight text-black">
                    {settings.restaurant_name || 'MIKU — Mie Pedas'}
                  </div>
                  <div className="text-[11px] text-black font-bold mt-0.5">{settings.address}</div>
                  <div className="text-[11px] text-black font-bold">Telp: {settings.phone}</div>
                </div>

                <div className="space-y-1 text-[11px] pb-3 mb-3">
                  <div className="flex justify-between">
                    <span className="text-black font-extrabold">No. Invoice</span>
                    <span className="font-bold text-black">{order.invoice_number}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-black font-extrabold">Tipe / Meja</span>
                    <span className="font-semibold text-black">
                      {order.order_type === 'dine_in' ? `Dine In • ${order.table_label}` : 'Takeaway'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-black font-extrabold">Pelanggan</span>
                    <span className="font-extrabold text-black">{order.customer_name || 'Tamu'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-black font-extrabold">Kasir</span>
                    <span className="font-extrabold text-black">{order.cashier_name}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-black font-extrabold">Waktu</span>
                    <span className="font-extrabold text-black">{order.paid_at || order.created_at}</span>
                  </div>
                </div>

                <div className="space-y-2.5 border-b border-dashed border-black pb-3 mb-3">
                  {order.items.map((item, idx) => (
                    <div key={idx}>
                      <div className="flex justify-between font-semibold text-black">
                        <span>
                          {item.quantity}x {item.product_name}
                        </span>
                        <span>{formatRp(item.line_total)}</span>
                      </div>
                      {item.modifiers?.length > 0 && (
                        <div className="pl-3 text-[10px] text-black">
                          {item.modifiers.map((m, i) => (
                            <div key={i}>
                              + {m.name} {m.price_delta > 0 ? `(${formatRp(m.price_delta)})` : ''}
                            </div>
                          ))}
                        </div>
                      )}
                      {item.discount_amount > 0 && (
                        <div className="pl-3 text-[10px] text-black">
                          Diskon item: -{formatRp(item.discount_amount)}
                        </div>
                      )}
                      {item.notes && (
                        <div className="pl-3 text-[10px] italic text-black">Catatan: {item.notes}</div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="space-y-1 text-[11px] border-b border-dashed border-black pb-3 mb-3">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatRp(order.subtotal)}</span>
                  </div>
                  {order.order_discount_amount > 0 && (
                    <div className="flex justify-between text-black">
                      <span>
                        Diskon Order
                        {order.order_discount_type === 'percent' ? ` (${order.order_discount_value}%)` : ''}
                      </span>
                      <span>-{formatRp(order.order_discount_amount)}</span>
                    </div>
                  )}
                  {order.tax_amount > 0 && (
                    <div className="flex justify-between">
                      <span>Pajak PB1 ({order.tax_percent}%)</span>
                      <span>{formatRp(order.tax_amount)}</span>
                    </div>
                  )}
                  {order.service_amount > 0 && (
                    <div className="flex justify-between">
                      <span>Service ({order.service_percent}%)</span>
                      <span>{formatRp(order.service_amount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-extrabold pt-1 border-t border-black">
                    <span>TOTAL</span>
                    <span>{formatRp(order.grand_total)}</span>
                  </div>
                </div>

                <div className="space-y-1 text-[11px] border-b border-dashed border-black pb-3 mb-3">
                  <div className="flex justify-between">
                    <span>Status</span>
                    <span className="font-bold uppercase">{order.status === 'paid' ? 'LUNAS' : order.status}</span>
                  </div>
                  {order.payment_method && (
                    <div className="flex justify-between">
                      <span>Metode Bayar</span>
                      <span className="font-bold uppercase">{order.payment_method}</span>
                    </div>
                  )}
                  {order.payment_method === 'tunai' && (
                    <>
                      <div className="flex justify-between">
                        <span>Tunai Diterima</span>
                        <span>{formatRp(order.cash_received)}</span>
                      </div>
                      <div className="flex justify-between font-bold">
                        <span>Kembalian</span>
                        <span>{formatRp(order.cash_change)}</span>
                      </div>
                    </>
                  )}
                  {order.payment_method === 'qris' && order.qris_ref && (
                    <div className="flex justify-between">
                      <span>Ref QRIS</span>
                      <span>{order.qris_ref}</span>
                    </div>
                  )}
                </div>

                {order.notes && (
                  <div className="text-[10px] text-black mb-3 italic">Catatan Order: {order.notes}</div>
                )}

                <div className="text-center text-[10px] text-black">
                  {settings.receipt_footer || 'Terima kasih sudah makan di Miku!'}
                </div>
              </>
            ) : (
              /* KITCHEN ORDER TICKET */
              <>
                <div className="text-center border-b-2 border-black pb-2 mb-3">
                  <div className="text-sm font-extrabold tracking-wide">*** TIKET DAPUR ***</div>
                  <div className="text-xs font-bold mt-1">
                    {order.order_type === 'dine_in' ? `DINE IN • ${order.table_label}` : 'TAKEAWAY'}
                  </div>
                  <div className="text-[11px] text-black">{order.invoice_number}</div>
                </div>

                <div className="flex justify-between text-[11px] border-b border-dashed border-black pb-2 mb-3">
                  <span>Pemesan: {order.customer_name || 'Tamu'}</span>
                  <span>{(order.created_at || '').slice(11, 16)}</span>
                </div>

                <div className="space-y-3">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="border-b border-dashed border-black pb-2">
                      <div className="text-sm font-extrabold">
                        [{item.quantity}x] {item.product_name}
                      </div>
                      {item.modifiers?.length > 0 && (
                        <div className="pl-2 mt-1 space-y-0.5 text-xs font-semibold">
                          {item.modifiers.map((m, i) => (
                            <div key={i}>• {m.name}</div>
                          ))}
                        </div>
                      )}
                      {item.notes && (
                        <div className="pl-2 mt-1 text-xs font-bold underline">CATATAN: {item.notes}</div>
                      )}
                    </div>
                  ))}
                </div>

                {order.notes && (
                  <div className="mt-3 p-2 border border-black text-xs font-bold">
                    NOTE ORDER: {order.notes}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-4 border-t border-slate-100 flex items-center justify-end gap-3 bg-white rounded-b-2xl">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Tutup
          </button>
          <button
            onClick={handlePrint}
            className="px-5 py-2 rounded-xl bg-[#12DAE5] hover:bg-[#0cbcc6] text-slate-950 text-sm font-bold flex items-center gap-2 shadow-sm transition"
          >
            <Printer className="w-4 h-4" />
            Cetak {mode === 'invoice' ? 'Invoice' : 'Tiket Dapur'}
            <ExternalLink className="w-3 h-3 opacity-50" />
          </button>
        </div>
      </div>
    </div>
  );
};
