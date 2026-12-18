import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { KeyRound, Plus, RefreshCw, UserCheck, UserX } from 'lucide-react';
import type { UserRole } from '../types';
import {
  createAccount,
  listAccounts,
  resetAccountPassword,
  ROLE_LABELS,
  updateAccount,
  type MesAccount,
} from '../services/authClient';

const ROLES: UserRole[] = ['operator', 'supervisor', 'qc', 'manager', 'admin'];
const inputClass =
  'w-full border border-slate-200 bg-white rounded px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-teal-600';

function formatWhen(iso: string | null) {
  if (!iso) return 'Never';
  const d = new Date(iso);
  return `${d.toLocaleDateString()} ${d.toTimeString().slice(0, 5)}`;
}

/** Admin only: create staff accounts, set roles, reset passwords, disable leavers. */
export function UserAccountsPanel({
  currentAccountId,
  onNotify,
}: {
  currentAccountId: string;
  onNotify: (msg: string) => void;
}) {
  const [accounts, setAccounts] = useState<MesAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [form, setForm] = useState({ username: '', displayName: '', role: 'operator' as UserRole, password: '' });
  const [creating, setCreating] = useState(false);
  const [resetFor, setResetFor] = useState<MesAccount | null>(null);
  const [resetPw, setResetPw] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setAccounts(await listAccounts());
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load accounts.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const a = await createAccount({ ...form, username: form.username.trim(), displayName: form.displayName.trim() });
      onNotify(`Account "${a.username}" created. Give them the temporary password; they will choose their own at first sign-in.`);
      setForm({ username: '', displayName: '', role: 'operator', password: '' });
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not create the account.');
    } finally {
      setCreating(false);
    }
  }

  async function patch(a: MesAccount, change: { role?: UserRole; active?: boolean }, done: string) {
    setBusyId(a.id);
    try {
      await updateAccount(a.id, change);
      onNotify(done);
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not update the account.');
      await load();
    } finally {
      setBusyId('');
    }
  }

  async function handleReset(e: FormEvent) {
    e.preventDefault();
    if (!resetFor) return;
    setBusyId(resetFor.id);
    try {
      await resetAccountPassword(resetFor.id, resetPw);
      onNotify(`Temporary password set for "${resetFor.username}". They must choose a new one when they sign in.`);
      setResetFor(null);
      setResetPw('');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not reset the password.');
    } finally {
      setBusyId('');
    }
  }

  return (
    <div className="space-y-5">
      <div className="p-4 bg-teal-50 border border-teal-200 rounded-md text-teal-900 leading-relaxed">
        Everyone signs in with their own username and works on the same plant data. Their <b>role</b> decides what
        they can do (see <i>Role Permissions</i>). New accounts and password resets get a <b>temporary password</b>;
        the person must choose their own the first time they sign in. Disable accounts of people who leave instead of
        sharing passwords.
      </div>

      {/* Create */}
      <form onSubmit={handleCreate} className="p-4 border border-slate-200 rounded-md bg-white space-y-3">
        <div className="flex items-center gap-2 font-semibold text-slate-800">
          <Plus className="w-4 h-4 text-teal-700" /> Add a user
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Username</span>
            <input
              className={inputClass}
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
              placeholder="e.g. ali.ahmad"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Full name</span>
            <input
              className={inputClass}
              value={form.displayName}
              onChange={(e) => setForm({ ...form, displayName: e.target.value })}
              placeholder="e.g. Ali Ahmad"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Role</span>
            <select
              className={inputClass}
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="font-medium text-slate-600">Temporary password (8+ characters)</span>
            <input
              className={inputClass}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              minLength={8}
              required
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={creating}
          className="px-3.5 py-2 font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md"
        >
          {creating ? 'Creating...' : 'Create account'}
        </button>
      </form>

      {/* List */}
      <div className="border border-slate-200 rounded-md bg-white overflow-x-auto">
        <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
          <span className="font-semibold text-slate-800">User accounts ({accounts.length})</span>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 text-slate-500 hover:text-slate-800"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
        {error && <div className="p-4 text-red-700">{error}</div>}
        <table className="w-full text-left">
          <thead className="bg-[#F7F8FA] text-slate-500">
            <tr>
              <th className="px-4 py-2 font-medium">User</th>
              <th className="px-4 py-2 font-medium">Role</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Last sign-in</th>
              <th className="px-4 py-2 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {accounts.map((a) => {
              const isMe = a.id === currentAccountId;
              const busy = busyId === a.id;
              return (
                <tr key={a.id} className={a.active ? '' : 'opacity-60'}>
                  <td className="px-4 py-2.5">
                    <div className="font-semibold text-slate-900">
                      {a.displayName} {isMe && <span className="text-teal-700 font-normal">(you)</span>}
                    </div>
                    <div className="font-mono text-slate-500">{a.username}</div>
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      className={inputClass}
                      value={a.role}
                      disabled={busy}
                      onChange={(e) => {
                        const role = e.target.value as UserRole;
                        void patch(a, { role }, `${a.username} is now ${ROLE_LABELS[role]}.`);
                      }}
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="px-4 py-2.5">
                    {a.active ? (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-semibold">Active</span>
                    ) : (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 font-semibold">Disabled</span>
                    )}
                    {a.mustChangePassword && a.active && (
                      <div className="mt-1 text-amber-700">Temporary password</div>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600 whitespace-nowrap">{formatWhen(a.lastLoginAt)}</td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setResetFor(a);
                          setResetPw('');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 border border-slate-200 rounded hover:border-teal-600 text-slate-700"
                      >
                        <KeyRound className="w-3.5 h-3.5" /> Reset password
                      </button>
                      {!isMe &&
                        (a.active ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void patch(a, { active: false }, `${a.username} is disabled and signed out.`)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-red-200 text-red-700 rounded hover:bg-red-50"
                          >
                            <UserX className="w-3.5 h-3.5" /> Disable
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void patch(a, { active: true }, `${a.username} can sign in again.`)}
                            className="inline-flex items-center gap-1 px-2 py-1 border border-emerald-200 text-emerald-700 rounded hover:bg-emerald-50"
                          >
                            <UserCheck className="w-3.5 h-3.5" /> Enable
                          </button>
                        ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {resetFor && (
        <form onSubmit={handleReset} className="p-4 border border-amber-200 bg-amber-50 rounded-md space-y-3">
          <div className="font-semibold text-amber-900">
            Set a temporary password for {resetFor.displayName} ({resetFor.username})
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1">
              <span className="font-medium text-amber-900">Temporary password (8+ characters)</span>
              <input
                className={inputClass}
                value={resetPw}
                onChange={(e) => setResetPw(e.target.value)}
                minLength={8}
                autoFocus
                required
              />
            </label>
            <button
              type="submit"
              disabled={busyId === resetFor.id}
              className="px-3.5 py-2 font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-md"
            >
              Set temporary password
            </button>
            <button
              type="button"
              onClick={() => setResetFor(null)}
              className="px-3.5 py-2 font-medium text-slate-700 bg-white border border-slate-200 rounded-md"
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
