import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Calculator, Delete, X } from 'lucide-react';
import type { CurrencyCode, CurrencyExponent } from '../../domain/entities/types';
import {
  canAppendDecimal,
  evaluateCalculatorExpression,
  formatRationalDecimal,
  MAX_EXPRESSION_LENGTH,
} from '../../domain/expenses/calculatorEngine';
import {
  formatMinorAmount,
  formatMinorToInputString,
  parseAmountToMinor,
} from '../../domain/expenses/moneyAndSplits';

export interface AmountCalculatorModalProps {
  readonly open: boolean;
  readonly initialAmountRaw: string;
  readonly currencyCode: CurrencyCode;
  readonly currencyExponent: CurrencyExponent;
  readonly onApply: (formattedAmount: string) => void;
  readonly onClose: () => void;
}

const KEYPAD_ROWS = [
  [
    { label: 'C', ariaLabel: 'Clear', value: 'CLEAR', kind: 'action' as const },
    { label: '⌫', ariaLabel: 'Backspace', value: 'BACKSPACE', kind: 'action' as const },
    { label: '÷', ariaLabel: 'Divide', value: '÷', kind: 'operator' as const },
    { label: '×', ariaLabel: 'Multiply', value: '×', kind: 'operator' as const },
  ],
  [
    { label: '7', ariaLabel: '7', value: '7', kind: 'digit' as const },
    { label: '8', ariaLabel: '8', value: '8', kind: 'digit' as const },
    { label: '9', ariaLabel: '9', value: '9', kind: 'digit' as const },
    { label: '−', ariaLabel: 'Subtract', value: '−', kind: 'operator' as const },
  ],
  [
    { label: '4', ariaLabel: '4', value: '4', kind: 'digit' as const },
    { label: '5', ariaLabel: '5', value: '5', kind: 'digit' as const },
    { label: '6', ariaLabel: '6', value: '6', kind: 'digit' as const },
    { label: '+', ariaLabel: 'Add', value: '+', kind: 'operator' as const },
  ],
  [
    { label: '1', ariaLabel: '1', value: '1', kind: 'digit' as const },
    { label: '2', ariaLabel: '2', value: '2', kind: 'digit' as const },
    { label: '3', ariaLabel: '3', value: '3', kind: 'digit' as const },
    { label: '=', ariaLabel: 'Equals', value: 'EQUALS', kind: 'equals' as const },
  ],
  [
    { label: '0', ariaLabel: '0', value: '0', kind: 'digit' as const },
    { label: '.', ariaLabel: 'Decimal point', value: '.', kind: 'digit' as const },
  ],
] as const;

export function AmountCalculatorModal({
  open,
  initialAmountRaw,
  currencyCode,
  currencyExponent,
  onApply,
  onClose,
}: AmountCalculatorModalProps): ReactNode {
  const [expression, setExpression] = useState('');
  const [hasPressedEquals, setHasPressedEquals] = useState(false);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  // Seed expression each time the calculator opens (from valid current amountRaw, else blank).
  useEffect(() => {
    if (!open) return;
    const parsed = parseAmountToMinor(initialAmountRaw, currencyExponent);
    if (parsed.ok) {
      setExpression(formatMinorToInputString(parsed.amountMinor, currencyExponent));
    } else {
      setExpression('');
    }
    setHasPressedEquals(false);
    dialogRef.current?.focus();
  }, [open, initialAmountRaw, currencyExponent]);

  const evaluation = useMemo(() => {
    if (expression.trim().length === 0) return null;
    return evaluateCalculatorExpression(expression, currencyExponent);
  }, [expression, currencyExponent]);

  const appendChar = (char: string): void => {
    setHasPressedEquals(false);
    setExpression((prev) => {
      if (prev.length >= MAX_EXPRESSION_LENGTH) return prev;
      if (char === '.' && !canAppendDecimal(prev)) return prev;
      return `${prev}${char}`;
    });
  };

  const handleClear = (): void => {
    setExpression('');
    setHasPressedEquals(false);
  };

  const handleBackspace = (): void => {
    setHasPressedEquals(false);
    setExpression((prev) => prev.slice(0, -1));
  };

  const handleEquals = (): void => {
    setHasPressedEquals(true);
    const result = evaluateCalculatorExpression(expression, currencyExponent);
    if (result.ok && !result.wasRounded) {
      // Exact result: replace cleanly with exact decimal representation (no precision loss).
      setExpression(formatRationalDecimal(result.rational, currencyExponent + 4, true));
    }
    // When rounded (wasRounded === true), keep original expression visible so the rounding badge
    // stays transparent before the user chooses Use Result.
  };

  const handleUseResult = (): void => {
    const result = evaluateCalculatorExpression(expression, currencyExponent);
    if (!result.ok) {
      setHasPressedEquals(true);
      return;
    }
    onApply(formatMinorToInputString(result.amountMinor, currencyExponent));
    onClose();
  };

  // Capture-phase keyboard handling so Escape never hits background ConfirmDialog and Enter never submits ExpenseForm.
  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key === 'Tab') {
        const container = dialogRef.current;
        if (!container) return;
        const focusable = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) return;
        const first = focusable[0]!;
        const last = focusable[focusable.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === first || active === container) {
            event.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }

      const activeTag = document.activeElement as HTMLElement | null;
      const onActionBtn = activeTag?.dataset.calcAction === 'apply' || activeTag?.dataset.calcAction === 'cancel';

      if (event.key === 'Enter') {
        if (onActionBtn) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        handleEquals();
        return;
      }

      if (event.key === '=') {
        event.preventDefault();
        event.stopPropagation();
        handleEquals();
        return;
      }

      if (event.key === 'Backspace') {
        event.preventDefault();
        event.stopPropagation();
        handleBackspace();
        return;
      }

      if (event.key === 'Delete' || event.key === 'c' || event.key === 'C') {
        event.preventDefault();
        event.stopPropagation();
        handleClear();
        return;
      }

      if (event.key >= '0' && event.key <= '9') {
        event.preventDefault();
        event.stopPropagation();
        appendChar(event.key);
        return;
      }

      if (event.key === '.') {
        event.preventDefault();
        event.stopPropagation();
        appendChar('.');
        return;
      }

      if (event.key === '+') {
        event.preventDefault();
        event.stopPropagation();
        appendChar('+');
        return;
      }
      if (event.key === '-') {
        event.preventDefault();
        event.stopPropagation();
        appendChar('−');
        return;
      }
      if (event.key === '*' || event.key === 'x' || event.key === 'X') {
        event.preventDefault();
        event.stopPropagation();
        appendChar('×');
        return;
      }
      if (event.key === '/') {
        event.preventDefault();
        event.stopPropagation();
        appendChar('÷');
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  });

  if (!open) return null;

  const formattedResult =
    evaluation?.ok === true
      ? formatMinorAmount(evaluation.amountMinor, currencyCode, currencyExponent)
      : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="amount-calculator-title"
        aria-describedby="amount-calculator-preview"
        className="w-full max-w-sm rounded-t-2xl border border-slate-200 bg-white p-4 shadow-xl outline-none sm:rounded-2xl sm:p-5"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Calculator className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3 id="amount-calculator-title" className="text-base font-semibold text-slate-900">
                Amount Calculator
              </h3>
              <p className="text-[11px] text-slate-500">
                {currencyCode} · Exact decimal arithmetic
              </p>
            </div>
          </div>
          <button
            type="button"
            data-calc-action="cancel"
            aria-label="Close calculator"
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Display panel */}
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3">
          <div
            data-testid="calculator-expression"
            className="min-h-[28px] break-all text-right font-mono text-lg font-medium tabular-nums text-slate-900"
          >
            {expression.length > 0 ? expression : '0'}
          </div>

          <div id="amount-calculator-preview" aria-live="polite" className="mt-1.5 min-h-[24px] text-right">
            {evaluation === null ? (
              <span className="text-xs text-slate-500">Enter an amount or calculation</span>
            ) : evaluation.ok ? (
              <div className="space-y-1">
                <p className="font-mono text-sm font-semibold tabular-nums text-brand-800">
                  = {formattedResult}
                </p>
                {evaluation.wasRounded && (
                  <p
                    data-testid="calculator-rounding-badge"
                    className="inline-flex flex-wrap items-center justify-end gap-1 rounded-lg bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-200"
                  >
                    <span>Exact: {evaluation.exactPreview}</span>
                    <span>·</span>
                    <span>Rounded half-up to {formattedResult}</span>
                  </p>
                )}
              </div>
            ) : (
              <p role={hasPressedEquals ? 'alert' : undefined} className="text-xs font-medium text-rose-700">
                {evaluation.message}
              </p>
            )}
          </div>
        </div>

        {/* Keypad */}
        <div className="mt-3 space-y-2">
          {KEYPAD_ROWS.slice(0, 4).map((row, rowIdx) => (
            <div key={rowIdx} className="grid grid-cols-4 gap-2">
              {row.map((btn) => {
                const classes =
                  btn.kind === 'equals'
                    ? 'bg-brand-700 text-white hover:bg-brand-800'
                    : btn.kind === 'operator'
                      ? 'bg-brand-50 text-brand-800 hover:bg-brand-100 ring-1 ring-brand-100'
                      : btn.kind === 'action'
                        ? 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        : 'bg-white text-slate-900 hover:bg-slate-50 ring-1 ring-slate-200';
                return (
                  <button
                    key={btn.value}
                    type="button"
                    aria-label={btn.ariaLabel}
                    onClick={() => {
                      if (btn.value === 'CLEAR') handleClear();
                      else if (btn.value === 'BACKSPACE') handleBackspace();
                      else if (btn.value === 'EQUALS') handleEquals();
                      else appendChar(btn.value);
                    }}
                    className={`flex min-h-[48px] items-center justify-center rounded-xl text-base font-semibold transition ${classes}`}
                  >
                    {btn.value === 'BACKSPACE' ? (
                      <Delete className="h-5 w-5" aria-hidden="true" />
                    ) : (
                      btn.label
                    )}
                  </button>
                );
              })}
            </div>
          ))}

          {/* Bottom row: wide 0 + decimal */}
          <div className="grid grid-cols-4 gap-2">
            <button
              type="button"
              aria-label="0"
              onClick={() => appendChar('0')}
              className="col-span-3 flex min-h-[48px] items-center justify-center rounded-xl bg-white text-base font-semibold text-slate-900 ring-1 ring-slate-200 transition hover:bg-slate-50"
            >
              0
            </button>
            <button
              type="button"
              aria-label="Decimal point"
              onClick={() => appendChar('.')}
              className="flex min-h-[48px] items-center justify-center rounded-xl bg-white text-base font-semibold text-slate-900 ring-1 ring-slate-200 transition hover:bg-slate-50"
            >
              .
            </button>
          </div>
        </div>

        {/* Footer actions */}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            data-calc-action="cancel"
            onClick={onClose}
            className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            data-calc-action="apply"
            disabled={evaluation === null || !evaluation.ok}
            onClick={handleUseResult}
            className="min-h-[48px] rounded-xl bg-brand-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Use Result
          </button>
        </div>
      </div>
    </div>
  );
}
