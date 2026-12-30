import { Order, SettingsMap } from '../types';

const fmtRp = (n: number) => {
  const abs = Math.abs(Math.round(n || 0)).toLocaleString('id-ID');
  return n < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
};

const ESC = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const CATEGORY_ORDER: Record<string, number> = {
  'mie pedas': 1,
  'soto': 2,
  'mie yamin & kuah': 2,
  'dimsum & gorengan': 3,
  'minuman segar': 4,
  'paket hemat': 5,
  'tambahan': 6,
};

export function sortReceiptItems<T extends { category_name?: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const rankA = CATEGORY_ORDER[(a.category_name || '').trim().toLowerCase()] ?? 999;
    const rankB = CATEGORY_ORDER[(b.category_name || '').trim().toLowerCase()] ?? 999;
    return rankA - rankB;
  });
}

const SHARED_STYLES = `
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: 'Courier New', Courier, monospace;
    color: #000;
    background: #fff;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .receipt,
  .receipt * {
    color: #000 !important;
    border-color: #000 !important;
  }
  .receipt {
    margin: 0 auto;
    padding: 4mm 2mm;
    font-weight: bold;
  }
  .receipt.w80 { width: 72mm; }   /* 80mm roll - 4mm margin each side */
  .receipt.w58 { width: 48mm; }   /* 58mm roll - 5mm margin each side */
  .center { text-align: center; }
  .bold   { font-weight: bold; }
  .right  { text-align: right; }
  .small  { font-size: 9px; }
  .row {
    display: flex;
    justify-content: space-between;
    gap: 4px;
  }
  .row .label { 
    flex: 1; 
    font-weight: bold;

  }
  .row .value { flex-shrink: 0; text-align: right; white-space: nowrap; }
  .sep {
    border: none;
    border-top: 1px dashed #000;
    margin: 3mm 0;
  }
  .sep-solid {
    border: none;
    border-top: 1px solid #000;
    margin: 2mm 0;
  }
  .item-mods {
    padding-left: 3mm;
    font-size: 9px;
  }
  .total-row {
    display: flex;
    justify-content: space-between;
    font-weight: bold;
    font-size: 13px;
    padding-top: 2mm;
    border-top: 1px solid #000;
    margin-top: 1mm;
  }
  .footer {
    text-align: center;
    font-size: 8px;
    margin-top: 4mm;
    line-height: 1.4;
  }
  @media print {
    @page {
      margin: 0;
      padding: 0;
    }
    html, body {
      width: 100%;
      height: auto;
    }
  }
  @media screen {
    body {
      background: #e5e5e5;
      padding: 20px;
    }
    .receipt {
      background: #fff;
      box-shadow: 0 2px 12px rgba(0,0,0,0.15);
      border-radius: 4px;
    }
  }
`;

function buildInvoiceHTML(order: Order, settings: SettingsMap, width: '80mm' | '58mm'): string {
  const cls = width === '58mm' ? 'w58' : 'w80';
  const fontSize = width === '58mm' ? '9px' : '11px';

  const sortedItems = sortReceiptItems(order.items);
  const itemsHTML = sortedItems.map((it) => {
    const modsLines = (it.modifiers || [])
      .map((m) => `<div>+ ${ESC(m.name)}${m.price_delta > 0 ? ` (${fmtRp(m.price_delta)})` : ''}</div>`)
      .join('');
    const discLine = it.discount_amount > 0
      ? `<div class="item-mods">Diskon: -${fmtRp(it.discount_amount)}</div>`
      : '';
    const noteLine = it.notes
      ? `<div class="item-mods"><i>* ${ESC(it.notes)}</i></div>`
      : '';
    return `
      <div class="row">
        <span class="label">${it.quantity}x ${ESC(it.product_name)}</span>
        <span class="value">${fmtRp(it.line_total)}</span>
      </div>
      ${modsLines ? `<div class="item-mods">${modsLines}</div>` : ''}
      ${discLine}${noteLine}
    `;
  }).join('');

  return `<!DOCTYPE html>
<html><head>
<meta charset="UTF-8">
<title>Invoice ${ESC(order.invoice_number)}</title>
<style>${SHARED_STYLES}
  .receipt { font-size: ${fontSize}; line-height: 1.5; }
</style>
</head><body>
<div class="receipt ${cls}">

  <div class="center bold" style="font-size:14px; letter-spacing:0.5px;">
    ${ESC(settings.restaurant_name || 'MIKU — Mie Pedas')}
  </div>
  <div class="center small">${ESC(settings.address || '')}</div>
  <div class="center small">Telp: ${ESC(settings.phone || '')}</div>

  <hr class="sep">

  <div class="row"><span class="label">No. Invoice</span><span class="value bold">${ESC(order.invoice_number)}</span></div>
  <div class="row"><span class="label">Tipe</span><span class="value">${order.order_type === 'dine_in' ? `Dine In • ${ESC(order.table_label)}` : 'Takeaway'}</span></div>
  <div class="row"><span class="label">Pelanggan</span><span class="value">${ESC(order.customer_name || 'Tamu')}</span></div>
  <div class="row"><span class="label">Kasir</span><span class="value">${ESC(order.cashier_name)}</span></div>
  <div class="row"><span class="label">Waktu</span><span class="value">${ESC(order.paid_at || order.created_at)}</span></div>

  <hr class="sep">

  ${itemsHTML}

  <hr class="sep">

  <div class="row"><span class="label">Subtotal</span><span class="value">${fmtRp(order.subtotal)}</span></div>
  ${order.order_discount_amount > 0 ? `
  <div class="row"><span class="label">Diskon Order${order.order_discount_type === 'percent' ? ` (${order.order_discount_value}%)` : ''}</span><span class="value">-${fmtRp(order.order_discount_amount)}</span></div>
  ` : ''}
  ${order.tax_amount > 0 ? `
  <div class="row"><span class="label">Pajak PB1 (${order.tax_percent}%)</span><span class="value">${fmtRp(order.tax_amount)}</span></div>
  ` : ''}
  ${order.service_amount > 0 ? `
  <div class="row"><span class="label">Service (${order.service_percent}%)</span><span class="value">${fmtRp(order.service_amount)}</span></div>
  ` : ''}

  <div class="total-row">
    <span>TOTAL</span>
    <span>${fmtRp(order.grand_total)}</span>
  </div>

  <hr class="sep">

  <div class="row"><span class="label">Status</span><span class="value bold">${order.status === 'paid' ? 'LUNAS' : order.status.toUpperCase()}</span></div>
  ${order.payment_method ? `
  <div class="row"><span class="label">Bayar</span><span class="value bold">${order.payment_method.toUpperCase()}</span></div>
  ` : ''}
  ${order.payment_method === 'tunai' ? `
  <div class="row"><span class="label">Diterima</span><span class="value">${fmtRp(order.cash_received)}</span></div>
  <div class="row bold"><span class="label">Kembalian</span><span class="value">${fmtRp(order.cash_change)}</span></div>
  ` : ''}

  ${order.notes ? `<hr class="sep"><div class="small"><i>Catatan: ${ESC(order.notes)}</i></div>` : ''}

  <div class="footer">
    <hr class="sep">
    ${ESC(settings.receipt_footer || 'Terima kasih sudah makan di Miku!')}
  </div>

</div>
<script>window.onafterprint=function(){window.close()};window.onload=function(){window.print()}<\/script>
</body></html>`;
}

function buildKitchenHTML(order: Order, width: '80mm' | '58mm'): string {
  const cls = width === '58mm' ? 'w58' : 'w80';
  const fontSize = width === '58mm' ? '10px' : '12px';

  const sortedItems = sortReceiptItems(order.items);
  const itemsHTML = sortedItems.map((it) => {
    const modsLines = (it.modifiers || [])
      .map((m) => `<div style="padding-left:4mm; font-size:${width === '58mm' ? '10px' : '11px'};">• ${ESC(m.name)}</div>`)
      .join('');
    const noteLine = it.notes
      ? `<div style="padding-left:4mm; font-weight:bold; text-decoration:underline;">CATATAN: ${ESC(it.notes)}</div>`
      : '';
    return `
      <div style="border-bottom:1px dashed #000; padding-bottom:2mm; margin-bottom:2mm;">
        <div class="bold" style="font-size:${width === '58mm' ? '12px' : '14px'};">[${it.quantity}x] ${ESC(it.product_name)}</div>
        ${modsLines}${noteLine}
      </div>
    `;
  }).join('');

  return `<!DOCTYPE html>
<html><head>
<meta charset="UTF-8">
<title>KOT ${ESC(order.invoice_number)}</title>
<style>${SHARED_STYLES}
  .receipt { font-size: ${fontSize}; line-height: 1.5; }
</style>
</head><body>
<div class="receipt ${cls}">

  <div class="center bold" style="font-size:16px; border-bottom:2px solid #000; padding-bottom:2mm; margin-bottom:3mm;">
    *** TIKET DAPUR ***
  </div>
  <div class="center bold" style="font-size:13px;">
    ${order.order_type === 'dine_in' ? `DINE IN • ${ESC(order.table_label)}` : 'TAKEAWAY'}
  </div>
  <div class="center small">${ESC(order.invoice_number)}</div>

  <hr class="sep">

  <div class="row" style="margin-bottom:3mm;">
    <span>Pemesan: ${ESC(order.customer_name || 'Tamu')}</span>
    <span>${(order.created_at || '').slice(11, 16)}</span>
  </div>

  ${itemsHTML}

  ${order.notes ? `
  <div style="border:1px solid #000; padding:2mm; margin-top:2mm; font-weight:bold;">
    NOTE ORDER: ${ESC(order.notes)}
  </div>
  ` : ''}

</div>
<script>window.onafterprint=function(){window.close()};window.onload=function(){window.print()}<\/script>
</body></html>`;
}

export function printReceipt(
  order: Order,
  settings: SettingsMap,
  mode: 'invoice' | 'kitchen',
  paperWidth: '80mm' | '58mm' = '80mm'
) {
  const html = mode === 'invoice'
    ? buildInvoiceHTML(order, settings, paperWidth)
    : buildKitchenHTML(order, paperWidth);

  const win = window.open('', '_blank', 'width=400,height=600');
  if (!win) {
    alert('Pop-up diblokir browser. Izinkan pop-up untuk mencetak struk.');
    return;
  }
  win.document.write(html);
  win.document.close();
}
