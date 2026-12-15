'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

export default function Pagination({
  page = 1,
  pageSize = 20,
  total = 0,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100]
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  // Build compact page number list (e.g. [1, '...', 4, 5, 6, '...', 12])
  const pages = [];
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pages.push(i);
  } else {
    pages.push(1);
    if (safePage > 3) pages.push('...');
    const lo = Math.max(2, safePage - 1);
    const hi = Math.min(totalPages - 1, safePage + 1);
    for (let i = lo; i <= hi; i++) pages.push(i);
    if (safePage < totalPages - 2) pages.push('...');
    pages.push(totalPages);
  }

  return (
    <div
      style={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 10,
        marginTop: 12,
        paddingTop: 10,
        borderTop: '1px solid #E2E8F0',
        fontSize: 12.5,
        color: '#475569'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span>
          Menampilkan <strong>{start.toLocaleString('id-ID')}–{end.toLocaleString('id-ID')}</strong> dari{' '}
          <strong>{total.toLocaleString('id-ID')}</strong> data
        </span>
        {onPageSizeChange && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span>Baris:</span>
            <select
              className="pos-select"
              style={{ width: 68, padding: '3px 6px', fontSize: 12 }}
              value={pageSize}
              onChange={(e) => {
                onPageSizeChange(Number(e.target.value));
                if (onPageChange) onPageChange(1);
              }}
            >
              {pageSizeOptions.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
        <button
          type="button"
          className="pos-btn pos-btn-sm"
          disabled={safePage <= 1}
          onClick={() => onPageChange && onPageChange(safePage - 1)}
          title="Halaman Sebelumnya"
        >
          <ChevronLeft size={14} /> Prev
        </button>

        {pages.map((p, idx) =>
          p === '...' ? (
            <span key={`dots-${idx}`} style={{ padding: '0 4px', color: '#94A3B8' }}>…</span>
          ) : (
            <button
              key={p}
              type="button"
              className={`pos-btn pos-btn-sm ${p === safePage ? 'pos-btn-primary' : ''}`}
              style={{ minWidth: 30, justifyContent: 'center' }}
              onClick={() => onPageChange && onPageChange(p)}
            >
              {p}
            </button>
          )
        )}

        <button
          type="button"
          className="pos-btn pos-btn-sm"
          disabled={safePage >= totalPages}
          onClick={() => onPageChange && onPageChange(safePage + 1)}
          title="Halaman Berikutnya"
        >
          Next <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
