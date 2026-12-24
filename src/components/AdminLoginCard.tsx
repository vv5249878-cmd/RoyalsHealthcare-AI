import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthUser } from '../lib/types';
import { CapsLockHint, PasswordStrengthMeter } from './PasswordEnhancements';

const REMEMBER_ADMIN_EMAIL_KEY = 'royals_remembered_admin_email';

interface AdminLoginCardProps {
  onAuthenticated: (user: AuthUser) => void;
}

/**
 * Dark Executive Navy theme strictly for the single permanent hospital administrator.
 * Shows the one-time setup form only until the official hospital/clinic email is created;
 * afterward, setup permanently disappears and only sign-in with that permanent email is allowed.
 */
export function AdminLoginCard({ onAuthenticated }: AdminLoginCardProps) {
  const [setupRequired, setSetupRequired] = useState<boolean | null>(null);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [rememberEmail, setRememberEmail] = useState(false);
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiRequest<{ setupRequired: boolean }>('/api/auth/admin/status')
      .then((res) => setSetupRequired(res.setupRequired))
      .catch(() => setSetupRequired(false));
    try {
      const saved = window.localStorage.getItem(REMEMBER_ADMIN_EMAIL_KEY);
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleCapsLock = (e: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState('CapsLock'));
  };

  const isSetup = setupRequired === true;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      try {
        if (rememberEmail && email.trim()) {
          window.localStorage.setItem(REMEMBER_ADMIN_EMAIL_KEY, email.trim());
        } else {
          window.localStorage.removeItem(REMEMBER_ADMIN_EMAIL_KEY);
        }
      } catch {
        // ignore
      }
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid administrator credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/admin/setup', {
        method: 'POST',
        body: JSON.stringify({ fullName, email, mobile, password }),
      });
      setSetupRequired(false);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create administrator account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-lg overflow-hidden shadow-xl text-slate-100 h-full flex flex-col">
      <div className="h-1.5 bg-gradient-to-r from-blue-500 via-blue-400 to-sky-400" />
      <div className="p-7 sm:p-8 flex-1 flex flex-col justify-center space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-blue-300">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
            Admin Portal
          </div>
          <h2 className="font-display text-2xl font-bold text-white tracking-tight">
            {isSetup ? 'Initial Admin Setup' : 'Admin Login'}
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            {isSetup
              ? 'Register the official hospital or clinic email ID. Once created, it is permanent and admin must sign in with that email only.'
              : 'Sign in using the permanent hospital or clinic administrator email ID and password.'}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 text-sm text-red-200 bg-red-950/70 border border-red-800/80 rounded-md"
          >
            {error}
          </div>
        )}

        {setupRequired === null ? (
          <p className="text-sm text-slate-400 py-4">Checking administrator status…</p>
        ) : isSetup ? (
          <form onSubmit={handleSetup} className="space-y-3.5">
            <div>
              <label
                htmlFor="admin-setup-name"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1"
              >
                Administrator Name
              </label>
              <input
                id="admin-setup-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm text-white bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="admin-setup-email"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1"
              >
                Permanent Hospital / Clinic Email
              </label>
              <input
                id="admin-setup-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="clinic@example.com"
                className="w-full px-3.5 py-2 text-sm text-white placeholder-slate-500 bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="admin-setup-mobile"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1"
              >
                Mobile Number (Optional)
              </label>
              <input
                id="admin-setup-mobile"
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="w-full px-3.5 py-2 text-sm text-white bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:outline-none tabular-nums"
              />
            </div>
            <div>
              <label
                htmlFor="admin-setup-password"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-setup-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={handleCapsLock}
                  onKeyUp={handleCapsLock}
                  placeholder="Min 8 chars, upper, lower, number"
                  className="w-full px-3.5 py-2 pr-10 text-sm text-white placeholder-slate-500 bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20 focus:outline-none transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-sky-300"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <CapsLockHint visible={capsLockOn} theme="dark" />
              <PasswordStrengthMeter password={password} theme="dark" />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
            >
              {busy ? 'Locking Admin Email…' : 'Create Permanent Admin Account'}
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="admin-login-email"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1.5"
              >
                Permanent Admin Email
              </label>
              <input
                id="admin-login-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="hospital-admin@example.com"
                className="w-full px-3.5 py-2.5 text-sm text-white placeholder-slate-500 bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="admin-login-password"
                className="block text-xs font-medium uppercase tracking-wide text-slate-300 mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="admin-login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={handleCapsLock}
                  onKeyUp={handleCapsLock}
                  className="w-full px-3.5 py-2.5 pr-10 text-sm text-white bg-slate-950 border border-slate-700 rounded-md focus:border-sky-400 focus:ring-2 focus:ring-sky-500/20 focus:outline-none transition-shadow"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-sky-300"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Eye className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>
              <CapsLockHint visible={capsLockOn} theme="dark" />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-400 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberEmail}
                onChange={(e) => setRememberEmail(e.target.checked)}
                className="rounded border-slate-600 bg-slate-950 text-sky-400 focus:ring-sky-500"
              />
              Remember email on this device
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 active:scale-[0.99] disabled:opacity-50 rounded-md transition-all cursor-pointer"
            >
              {busy ? 'Authenticating…' : 'Sign In as Admin'}
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-500">
          <span>Admin-only permanent email</span>
          {!isSetup && setupRequired !== null && <span>Setup locked</span>}
        </div>
      </div>
    </div>
  );
}
