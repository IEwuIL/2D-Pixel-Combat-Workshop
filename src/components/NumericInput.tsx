import React, { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  value: number;
  onCommit: (next: number) => void;
  min?: number;
  max?: number;
  step?: number;
  decimals?: number;
  className?: string;
  placeholder?: string;
  title?: string;
  ariaLabel?: string;
  allowNegative?: boolean;
  autoFocus?: boolean;
  onBlurAfterCommit?: () => void;
  onCancel?: () => void;
}

function formatNum(val: number, decimals?: number): string {
  if (!Number.isFinite(val)) return '0';
  if (decimals !== undefined) {
    const fixed = val.toFixed(decimals);
    return fixed.replace(/(\.\d*?[1-9])0+$/u, '$1').replace(/\.0+$/u, '');
  }
  return String(Math.round(val * 1_000_000) / 1_000_000);
}

/**
 * Adobe PR-style buffered numeric input:
 * - Allows free intermediate typing ("0.0", "-", "", ".") while focused without snapping back
 * - Supports ArrowUp / ArrowDown stepping cleanly across positive and negative ranges
 * - Commits valid value on Enter or blur; reverts invalid/empty value back to last valid value on blur
 */
export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onCommit,
  min,
  max,
  step = 1,
  decimals = 4,
  className = '',
  placeholder,
  title,
  ariaLabel,
  allowNegative = true,
  autoFocus = false,
  onBlurAfterCommit,
  onCancel,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState(() => formatNum(value, decimals));
  const inputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(formatNum(value, decimals));
    }
  }, [value, decimals, focused]);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [autoFocus]);

  const clampValue = (raw: number): number => {
    let v = raw;
    if (!allowNegative && v < 0) v = 0;
    if (min !== undefined && v < min) v = min;
    if (max !== undefined && v > max) v = max;
    return Math.round(v * 1_000_000) / 1_000_000;
  };

  const commitDraft = (rawText: string) => {
    const trimmed = rawText.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      setDraft(formatNum(value, decimals));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(formatNum(value, decimals));
      return;
    }
    if (min !== undefined && parsed < min) {
      // Revert to last valid value if user leaves an invalid value like 0.0 when min=0.05
      setDraft(formatNum(value, decimals));
      return;
    }
    const clamped = clampValue(parsed);
    setDraft(formatNum(clamped, decimals));
    if (Math.abs(clamped - value) > 1e-9) {
      onCommit(clamped);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const base = Number(draft);
      const current = Number.isFinite(base) ? base : value;
      const mult = e.shiftKey ? 10 : 1;
      const delta = (e.key === 'ArrowUp' ? 1 : -1) * step * mult;
      const next = clampValue(current + delta);
      setDraft(formatNum(next, decimals));
      onCommit(next);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      commitDraft(draft);
      inputRef.current?.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelledRef.current = true;
      setDraft(formatNum(value, decimals));
      onCancel?.();
      inputRef.current?.blur();
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      value={draft}
      placeholder={placeholder}
      title={title}
      aria-label={ariaLabel}
      onFocus={(e) => {
        cancelledRef.current = false;
        setFocused(true);
        setDraft(formatNum(value, decimals));
        e.target.select();
      }}
      onChange={(e) => {
        const nextText = e.target.value;
        // Allow digits, optional leading minus, optional single decimal point
        const pattern = allowNegative ? /^-?\d*\.?\d*$/u : /^\d*\.?\d*$/u;
        if (nextText === '' || pattern.test(nextText)) {
          setDraft(nextText);
        }
      }}
      onKeyDown={handleKeyDown}
      onBlur={() => {
        setFocused(false);
        if (!cancelledRef.current) {
          commitDraft(draft);
          onBlurAfterCommit?.();
        }
        cancelledRef.current = false;
      }}
      className={className}
    />
  );
};
