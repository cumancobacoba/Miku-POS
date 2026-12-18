export function formatRp(value: number | null | undefined): string {
  const n = Math.round(Number(value) || 0);
  const abs = Math.abs(n).toLocaleString('id-ID');
  return n < 0 ? `-Rp ${abs}` : `Rp ${abs}`;
}

export function todayISO(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatTime(dateTimeStr: string | null | undefined): string {
  if (!dateTimeStr) return '-';
  return dateTimeStr.slice(11, 16) || dateTimeStr;
}

export function formatDateID(dateStr: string): string {
  if (!dateStr) return '-';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatMonthID(monthStr: string): string {
  if (!monthStr) return '-';
  const [y, m] = monthStr.slice(0, 7).split('-').map(Number);
  if (!y || !m) return monthStr;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
}
