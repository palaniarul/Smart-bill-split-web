import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, ShieldCheck } from 'lucide-react';
import {
  MAX_FRIEND_NAME_LENGTH,
  MAX_PAYMENT_HANDLE_LENGTH,
  type Friend,
} from '../../domain/entities/types';
import {
  findPotentialDuplicateFriends,
  validateFriendInput,
  type FriendInput,
} from '../../domain/validation/guards';
import { RepositoryValidationError } from '../../data/repositories/interfaces';

export interface FriendFormProps {
  readonly mode: 'create' | 'edit';
  readonly heading?: string;
  readonly submitLabel?: string;
  readonly initialFriend?: Friend;
  readonly existingFriends: readonly Friend[];
  readonly onSubmit: (input: FriendInput) => Promise<void>;
  readonly onCancel: () => void;
}

export function FriendForm({
  mode,
  heading,
  submitLabel,
  initialFriend,
  existingFriends,
  onSubmit,
  onCancel,
}: FriendFormProps): ReactNode {
  const [displayName, setDisplayName] = useState(initialFriend?.displayName ?? '');
  const [paymentHandle, setPaymentHandle] = useState(initialFriend?.paymentHandle ?? '');
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const duplicateMatches = useMemo(
    () => findPotentialDuplicateFriends(existingFriends, displayName, initialFriend?.id),
    [existingFriends, displayName, initialFriend?.id],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitError(null);

    const input: FriendInput = {
      displayName,
      paymentHandle: paymentHandle.trim() === '' ? null : paymentHandle,
    };

    const validation = validateFriendInput(input);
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
          error instanceof Error ? error.message : 'Unable to save friend. Please try again.',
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
          {heading ?? (mode === 'create' ? 'Add Friend' : 'Edit Friend')}
        </h3>
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
          No account needed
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
        <label htmlFor="friend-name-input" className="block text-sm font-medium text-slate-700">
          Display name <span className="text-rose-600">*</span>
        </label>
        <input
          id="friend-name-input"
          type="text"
          required
          maxLength={MAX_FRIEND_NAME_LENGTH}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
          placeholder="e.g., Arjun Kumar"
          aria-invalid={Boolean(errors.displayName)}
          aria-describedby={errors.displayName ? 'friend-name-error' : undefined}
          className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
        />
        {errors.displayName && (
          <p id="friend-name-error" className="mt-1 text-xs text-rose-700">
            {errors.displayName}
          </p>
        )}

        {duplicateMatches.length > 0 && (
          <div
            role="status"
            className="mt-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
            <p>
              <strong>Similar name already exists:</strong>{' '}
              {duplicateMatches
                .map((match) =>
                  match.archivedAt ? `${match.displayName} (archived)` : match.displayName,
                )
                .join(', ')}
              . Records are <strong>never merged automatically</strong> — you may still save if this
              is a different person.
            </p>
          </div>
        )}
      </div>

      <div>
        <label htmlFor="friend-handle-input" className="block text-sm font-medium text-slate-700">
          Payment handle or note{' '}
          <span className="text-xs font-normal text-slate-500">(optional)</span>
        </label>
        <input
          id="friend-handle-input"
          type="text"
          maxLength={MAX_PAYMENT_HANDLE_LENGTH}
          value={paymentHandle}
          onChange={(event) => setPaymentHandle(event.target.value)}
          placeholder="e.g., arjun@upi or pays via bank transfer"
          aria-invalid={Boolean(errors.paymentHandle)}
          aria-describedby="friend-handle-privacy"
          className="mt-1.5 min-h-[48px] w-full rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-brand-600 focus:outline-2 focus:outline-offset-0 focus:outline-brand-100"
        />
        {errors.paymentHandle && (
          <p role="alert" className="mt-1 text-xs text-rose-700">
            {errors.paymentHandle}
          </p>
        )}
        <p
          id="friend-handle-privacy"
          className="mt-2 flex items-start gap-1.5 text-[11px] leading-relaxed text-slate-500"
        >
          <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-700" aria-hidden="true" />
          <span>
            Privacy note: Enter only a public UPI VPA or short payment note. Never enter a UPI PIN,
            password, OTP, or banking credential. Saving a handle never triggers a payment
            automatically.
          </span>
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
          {submitting
            ? 'Saving…'
            : (submitLabel ?? (mode === 'create' ? 'Save Friend' : 'Save Changes'))}
        </button>
      </div>
    </form>
  );
}
