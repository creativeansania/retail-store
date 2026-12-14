'use client';

export function formatIDR(v) {
  return 'Rp ' + Math.round(Number(v || 0)).toLocaleString('id-ID');
}

export function formatDateTime(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    });
  } catch {
    return String(iso);
  }
}

export function formatDate(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleDateString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  } catch {
    return String(iso);
  }
}

export function getSavedOutletId() {
  if (typeof window === 'undefined') return null;
  const v = window.localStorage.getItem('kss_pos_outlet_id');
  return v ? Number(v) : null;
}

export function saveOutletId(id) {
  if (typeof window === 'undefined') return;
  if (id) window.localStorage.setItem('kss_pos_outlet_id', String(id));
}

export function getSavedPaperWidth() {
  if (typeof window === 'undefined') return '80mm';
  const v = window.localStorage.getItem('kss_pos_paper_width');
  return v === '58mm' || v === '80mm' ? v : '80mm';
}

export function savePaperWidth(w) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('kss_pos_paper_width', w);
}

export const LABEL_SIZES = [
  { id: '40x30', label: '40 × 30 mm', widthMm: 40, heightMm: 30, fontSize: 8.5, barHeight: 24 },
  { id: '50x30', label: '50 × 30 mm', widthMm: 50, heightMm: 30, fontSize: 9.5, barHeight: 28 },
  { id: '58x40', label: '58 × 40 mm', widthMm: 58, heightMm: 40, fontSize: 10.5, barHeight: 34 },
  { id: '60x40', label: '60 × 40 mm', widthMm: 60, heightMm: 40, fontSize: 11, barHeight: 36 },
  { id: '100x50', label: '100 × 50 mm', widthMm: 100, heightMm: 50, fontSize: 13, barHeight: 48 }
];

export function getSavedLabelSize() {
  if (typeof window === 'undefined') return '50x30';
  const v = window.localStorage.getItem('kss_pos_label_size');
  return LABEL_SIZES.some((s) => s.id === v) ? v : '50x30';
}

export function saveLabelSize(id) {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('kss_pos_label_size', id);
}

export function playBeep(type = 'ok') {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = type === 'err' ? 'sawtooth' : 'sine';
    osc.frequency.setValueAtTime(type === 'err' ? 240 : 1046, ctx.currentTime);
    gain.gain.setValueAtTime(0.07, ctx.currentTime);
    osc.start();
    osc.stop(ctx.currentTime + (type === 'err' ? 0.16 : 0.08));
    setTimeout(() => ctx.close().catch(() => {}), 250);
  } catch {
    // ignore
  }
}

export async function exportJsonToExcel(sheets, filename = 'laporan-kss.xlsx') {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows || []);
    XLSX.utils.book_append_sheet(wb, ws, String(s.name || 'Sheet1').slice(0, 31));
  }
  XLSX.writeFile(wb, filename);
}
