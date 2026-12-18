import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Boxes,
  ClipboardCheck,
  ShieldCheck,
  Thermometer,
  TrendingUp,
} from 'lucide-react';
import { signIn, type SessionUser } from '../services/authClient';

const inputClass =
  'w-full border border-slate-200 bg-white rounded-md px-3 py-2 text-sm text-slate-900 focus:outline-none focus:border-teal-600 focus:ring-1 focus:ring-teal-600';

export function AuthGate({ onSignedIn }: { onSignedIn: (user: SessionUser) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [signingIn, setSigningIn] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleSignIn(e: FormEvent) {
    e.preventDefault();
    setSigningIn(true);
    setErrorMsg('');
    try {
      const user = await signIn(username.trim(), password);
      setPassword('');
      onSignedIn(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-slate-900 flex flex-col">
      <header className="h-16 border-b border-slate-200 bg-white px-8 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          Manufacturing Execution System
        </span>
        <div className="hidden md:flex items-center gap-6 text-sm text-slate-500">
          <span>Batch Execution</span>
          <span aria-hidden="true">·</span>
          <span>Lot Inventory</span>
          <span aria-hidden="true">·</span>
          <span>HACCP Telemetry</span>
          <span aria-hidden="true">·</span>
          <span>Yield Control</span>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-14 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium text-teal-800">
            Food Processing Manufacturing Execution System
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight max-w-xl">
            Batch control, lot traceability, and real-time thermal yield optimization.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Manage the complete 9-step production lifecycle from versioned BOM explosion and
            lot-deducted material issue to HACCP sensor monitoring, QC quarantine release, and
            automatic finished goods posting.
          </p>

          <div className="pt-2 grid grid-cols-1 sm:grid-cols-2 gap-6 border-t border-slate-200">
            <div className="flex items-start gap-3">
              <ClipboardCheck className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">9-Step Batch Lifecycle</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Plan, check BOM shortages, release lot numbers, issue stock, log checks, and
                  auto-post passed output.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Thermometer className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Live HACCP Sensors</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Monitor kettles, pasteurizers, blast chillers, and cold rooms with live safe-band
                  drift alerts.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Boxes className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Lot-Level Inventory</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Centralized kg/g/L/ml unit normalization with FEFO lot deduction and bidirectional
                  recall search.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <TrendingUp className="w-5 h-5 text-teal-700 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Real-Time Yield Lab</h2>
                <p className="mt-1 text-sm text-slate-600">
                  Quantify thermal boil-off, weigh tolerance variance, and unit costing across every
                  production line.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-white border border-slate-200 rounded-lg p-8">
            <div className="flex items-center gap-2.5 text-slate-900">
              <ShieldCheck className="w-5 h-5 text-teal-700" />
              <h2 className="text-lg font-semibold">Facility Operator Sign-In</h2>
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Sign in with the username and password your MES Admin gave you.
            </p>

            <form className="mt-6 space-y-4" onSubmit={handleSignIn}>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Username</span>
                <input
                  className={inputClass}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  required
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-700">Password</span>
                <input
                  className={inputClass}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-md text-xs text-red-800"
                >
                  {errorMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={signingIn || !username.trim() || !password}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-md transition-colors whitespace-nowrap"
              >
                <span>{signingIn ? 'Signing in...' : 'Sign in'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <p className="mt-5 text-xs text-slate-500 leading-relaxed">
              Forgot your password? Ask an MES Admin to reset it.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
