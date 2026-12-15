'use client';

/**
 * Rupiah / Nominal input with live Indonesian thousand separators (e.g. 1.500.000).
 * Accepts numeric value or numeric string, emits clean digits-only string via onValueChange(raw).
 */
export function formatThousands(val) {
  if (val === '' || val === null || val === undefined) return '';
  const digits = String(val).replace(/[^\d]/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('id-ID');
}

export function parseThousands(val) {
  if (val === '' || val === null || val === undefined) return '';
  return String(val).replace(/[^\d]/g, '');
}

export default function CurrencyInput({
  value,
  onValueChange,
  className = 'pos-input',
  placeholder = '0',
  required = false,
  disabled = false,
  autoFocus = false,
  style = undefined
}) {
  const formatted = formatThousands(value);

  function handleChange(e) {
    const raw = parseThousands(e.target.value);
    if (onValueChange) onValueChange(raw);
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      className={className}
      placeholder={placeholder}
      value={formatted}
      onChange={handleChange}
      required={required}
      disabled={disabled}
      autoFocus={autoFocus}
      style={style}
    />
  );
}
