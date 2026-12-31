import { useState, type FormEvent, type ReactNode } from 'react';
import {
  COMMON_CURRENCY_PRESETS,
  DEFAULT_CURRENCY_CODE,
  DEFAULT_CURRENCY_EXPONENT,
  MAX_TRIP_DESCRIPTION_LENGTH,
  MAX_TRIP_NAME_LENGTH,
  SUPPORTED_CURRENCY_EXPONENTS,
  inferDefaultCurrencyExponent,
  type Trip,
} from '../../domain/entities/types';
import { validateTripInput, type TripInput } from '../../domain/validation/guards';
import { RepositoryValidationError } from '../../data/repositories/interfaces';

export interface TripFormProps {
  readonly mode: 'create' | 'edit';
  readonly initialTrip?: Trip;
  readonly currencyLocked?: boolean;
  readonly onSubmit: (input: TripInput) => Promise<void>;
  readonly onCancel: () => void;
}

export function TripForm({
  mode,
  initialTrip,
  currencyLocked = false,
  onSubmit,
  onCancel,
}: TripFormProps): ReactNode {
  const [name, setName] = useState(initialTrip?.name ?? '');
  const [description, setDescription] = useState(initialTrip?.description ?? '');
  const [startDate, setStartDate] = useState(initialTrip?.startDate ?? '');
  const [endDate, setEndDate] = useState(initialTrip?.endDate ?? '');
  const [currencyCode, setCurrencyCode] = useState(
    initialTrip?.currencyCode ?? DEFAULT_CURRENCY_CODE,
  );
  const [currencyExponent, setCurrencyExponent] = useState<string>(
    String(initialTrip?.currencyExponent ?? DEFAULT_CURRENCY_EXPONENT),
  );
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleCurrencyPreset = (nextCode: string): void => {
    if (currencyLocked) return;
    setCurrencyCode(nextCode);
    setCurrencyExponent(String(inferDefaultCurrencyExponent(nextCode)));
    setErrors((prev) => ({ ...prev, currencyCode: '', currencyExponent: '' }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitError(null);

    const parsedExponent = Number(currencyExponent);
    const input: TripInput = {
      name,
      description: description.trim() === '' ? null : description,
      startDate: startDate.trim() === '' ? null : startDate,
      endDate: endDate.trim() === '' ? null : endDate,
      currencyCode: currencyLocked && initialTrip ? initialTrip.currencyCode : currencyCode,
      currencyExponent:
        currencyLocked && initialTrip ? initialTrip.currencyExponent : parsedExponent,
    };

    const validation = validateTripInput(input);
    if (!validation.ok) {
      setErrors(validation.errors);
      return;
    }

    setErrors({});
    setSubmitting(true);
    try {
      await onSubmit(validation.value);
    } catch (error: unknown) {
      if (error instanceof RepositoryValidationError) {
        if (Object.keys(error.fieldErrors).length > 0) {
          setErrors(error.fieldErrors);
        }
        setSubmitError(error.message);
      } else {
        setSubmitError(
          error instanceof Error ? error.message : 'Unable to save trip. Please try again.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form
      onSubmit={(event) => void handleSubmit(event)}
      noValidate
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">
          {mode === 'create' ? 'Create New Trip' : 'Edit Trip Details'}
        </h3>
        <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-800">
          Per-trip currency
        </span>
      </div>

      {submitError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {submitError}
        </div>
      )}

      <div>
        <label htmlFor="trip-name-input" className="block text-sm font-medium text-slate-700">
          Trip name <span className="text-rose-600">*</span>
        </label>
        <input
          id="trip-name-input"
          type="text"
          required
          maxLength={MAX_TRIP_NAME_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g., Goa Weekend 2026"
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'trip-name-error' : undefined}
          className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
        />
        {errors.name && (
          <p id="trip-name-error" className="mt-1 text-xs text-rose-700">
            {errors.name}
          </p>
        )}
      </div>

      <div>
        <label htmlFor="trip-desc-input" className="block text-sm font-medium text-slate-700">
          Description <span className="text-xs font-normal text-slate-500">(optional)</span>
        </label>
        <textarea
          id="trip-desc-input"
          rows={2}
          maxLength={MAX_TRIP_DESCRIPTION_LENGTH}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="Short note about the outing or group"
          aria-invalid={Boolean(errors.description)}
          aria-describedby={errors.description ? 'trip-desc-error' : undefined}
          className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
        />
        {errors.description && (
          <p id="trip-desc-error" className="mt-1 text-xs text-rose-700">
            {errors.description}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="trip-start-date" className="block text-sm font-medium text-slate-700">
            Start date <span className="text-xs font-normal text-slate-500">(optional)</span>
          </label>
          <input
            id="trip-start-date"
            type="date"
            value={startDate}
            onChange={(event) => setStartDate(event.target.value)}
            aria-invalid={Boolean(errors.startDate)}
            aria-describedby={errors.startDate ? 'trip-start-error' : undefined}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
          />
          {errors.startDate && (
            <p id="trip-start-error" className="mt-1 text-xs text-rose-700">
              {errors.startDate}
            </p>
          )}
        </div>

        <div>
          <label htmlFor="trip-end-date" className="block text-sm font-medium text-slate-700">
            End date <span className="text-xs font-normal text-slate-500">(optional)</span>
          </label>
          <input
            id="trip-end-date"
            type="date"
            value={endDate}
            onChange={(event) => setEndDate(event.target.value)}
            aria-invalid={Boolean(errors.endDate)}
            aria-describedby={errors.endDate ? 'trip-end-error' : undefined}
            className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
          />
          {errors.endDate && (
            <p id="trip-end-error" className="mt-1 text-xs text-rose-700">
              {errors.endDate}
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">
            Currency Configuration
          </p>
          {currencyLocked && (
            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-medium text-amber-900">
              Locked
            </span>
          )}
        </div>
        {currencyLocked && (
          <p
            role="note"
            className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900"
          >
            Currency and minor-unit decimals cannot be changed because this trip already has
            recorded expenses, settlements, or Cash Pool contributions (including deleted records).
            Create a new trip to use a different currency.
          </p>
        )}
        <div className="mt-2 flex flex-wrap gap-1.5">
          {COMMON_CURRENCY_PRESETS.slice(0, 6).map((preset) => {
            const active = currencyCode.trim().toUpperCase() === preset.code;
            return (
              <button
                key={preset.code}
                type="button"
                disabled={currencyLocked}
                onClick={() => handleCurrencyPreset(preset.code)}
                className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  active
                    ? 'bg-brand-700 text-white'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {preset.code}
              </button>
            );
          })}
          <button
            type="button"
            disabled={currencyLocked}
            onClick={() => handleCurrencyPreset('JPY')}
            className={`min-h-[36px] rounded-lg px-2.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-60 ${
              currencyCode.trim().toUpperCase() === 'JPY'
                ? 'bg-brand-700 text-white'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
            }`}
          >
            JPY
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="trip-currency-code"
              className="block text-sm font-medium text-slate-700"
            >
              Currency code <span className="text-rose-600">*</span>
            </label>
            <input
              id="trip-currency-code"
              type="text"
              maxLength={3}
              disabled={currencyLocked}
              value={currencyCode}
              onChange={(event) => setCurrencyCode(event.target.value.toUpperCase())}
              placeholder="INR"
              aria-invalid={Boolean(errors.currencyCode)}
              aria-describedby={errors.currencyCode ? 'trip-currency-error' : undefined}
              className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-medium uppercase tracking-wider text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            />
            {errors.currencyCode && (
              <p id="trip-currency-error" className="mt-1 text-xs text-rose-700">
                {errors.currencyCode}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="trip-currency-exponent"
              className="block text-sm font-medium text-slate-700"
            >
              Minor-unit decimals <span className="text-rose-600">*</span>
            </label>
            <select
              id="trip-currency-exponent"
              disabled={currencyLocked}
              value={currencyExponent}
              onChange={(event) => setCurrencyExponent(event.target.value)}
              aria-invalid={Boolean(errors.currencyExponent)}
              aria-describedby={errors.currencyExponent ? 'trip-exponent-error' : undefined}
              className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500"
            >
              {SUPPORTED_CURRENCY_EXPONENTS.map((exp) => (
                <option key={exp} value={String(exp)}>
                  {exp === 0
                    ? '0 decimals (e.g., JPY)'
                    : exp === 2
                      ? '2 decimals (e.g., INR, USD)'
                      : exp === 3
                        ? '3 decimals (e.g., KWD, BHD)'
                        : '4 decimals (e.g., CLF)'}
                </option>
              ))}
            </select>
            {errors.currencyExponent && (
              <p id="trip-exponent-error" className="mt-1 text-xs text-rose-700">
                {errors.currencyExponent}
              </p>
            )}
          </div>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
          Amounts are stored as exact integer minor units using this exponent (default INR, 2
          decimals). No floating-point currency math is used.
        </p>
      </div>

      <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
        <button
          type="button"
          disabled={submitting}
          onClick={onCancel}
          className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="min-h-[48px] rounded-xl bg-brand-700 px-5 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50"
        >
          {submitting ? 'Saving…' : mode === 'create' ? 'Create Trip' : 'Save Changes'}
        </button>
      </div>
    </form>
  );
}
