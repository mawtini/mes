import { useState, type FormEvent } from 'react';
import { KeyRound, X } from 'lucide-react';
import { changePassword, type SessionUser } from '../services/authClient';

const inputClass =
  'w-full border border-slate-200 bg-white rounded-md px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600';

interface Props {
  user: SessionUser;
  /** First sign-in / after a reset: the person must choose a new password before using the MES. */
  forced?: boolean;
  onDone: (user: SessionUser) => void;
  onCancel?: () => void;
}

export function ChangePasswordForm({ user, forced = false, onDone, onCancel }: Props) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (next.length < 8) return setError('The new password must be at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    try {
      onDone(await changePassword(current, next));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the password.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-8 w-full max-w-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 text-slate-900">
          <KeyRound className="w-5 h-5 text-teal-700" />
          <h2 className="text-lg font-semibold">{forced ? 'Choose your own password' : 'Change password'}</h2>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="p-1 text-slate-400 hover:text-slate-800 rounded-md"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>
      <p className="mt-2 text-sm text-slate-600 leading-relaxed">
        {forced
          ? `Hi ${user.name}. You signed in with a temporary password. Choose a new one that only you know.`
          : `Signed in as ${user.username}.`}
      </p>

      <form className="mt-6 space-y-4" onSubmit={handleSubmit}>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">
            {forced ? 'Temporary password' : 'Current password'}
          </span>
          <input
            className={inputClass}
            type="password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
            autoComplete="current-password"
            autoFocus
            required
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">New password (at least 8 characters)</span>
          <input
            className={inputClass}
            type="password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-slate-700">Type the new password again</span>
          <input
            className={inputClass}
            type="password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            autoComplete="new-password"
            required
          />
        </label>

        {error && (
          <div role="alert" className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="w-full px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md transition-colors"
        >
          {busy ? 'Saving...' : 'Save new password'}
        </button>
      </form>
    </div>
  );
}
