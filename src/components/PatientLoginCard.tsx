import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api';
import type { AuthUser } from '../lib/types';
import { CapsLockHint, PasswordStrengthMeter } from './PasswordEnhancements';

const REMEMBER_PATIENT_EMAIL_KEY = 'royals_remembered_patient_email';

interface PatientLoginCardProps {
  onAuthenticated: (user: AuthUser, simulatedVerificationToken?: string) => void;
  defaultTab?: 'login' | 'register';
}

/**
 * Bright Daylight Clinical theme dedicated strictly to patient/user accounts.
 * Admin login lives separately on /admin/login with its own dark executive theme.
 */
export function PatientLoginCard({
  onAuthenticated,
  defaultTab = 'login',
}: PatientLoginCardProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot' | 'reset'>(defaultTab);

  // Login fields
  const [email, setEmail] = useState('');
  const [rememberEmail, setRememberEmail] = useState(false);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);

  // Register fields
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');

  // Reset fields
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [simulatedToken, setSimulatedToken] = useState<string | null>(null);

  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBER_PATIENT_EMAIL_KEY);
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // ignore storage restrictions
    }
  }, []);

  const handleCapsLock = (e: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(e.getModifierState('CapsLock'));
  };

  const clearFeedback = () => {
    setError(null);
    setStatusMsg(null);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/patient/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      try {
        if (rememberEmail && email.trim()) {
          window.localStorage.setItem(REMEMBER_PATIENT_EMAIL_KEY, email.trim());
        } else {
          window.localStorage.removeItem(REMEMBER_PATIENT_EMAIL_KEY);
        }
      } catch {
        // ignore
      }
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'User sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequest<{
        token: string;
        user: AuthUser;
        simulatedVerificationToken?: string;
      }>('/api/auth/patient/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          mobile,
          dateOfBirth: dateOfBirth || undefined,
          gender: gender || undefined,
          password,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user, res.simulatedVerificationToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string; simulatedResetToken?: string }>(
        '/api/auth/patient/request-reset',
        {
          method: 'POST',
          body: JSON.stringify({ email }),
        }
      );
      setStatusMsg(res.message);
      if (res.simulatedResetToken) {
        setSimulatedToken(res.simulatedResetToken);
        setResetToken(res.simulatedResetToken);
      }
      setMode('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to request reset.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/patient/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword }),
      });
      setStatusMsg(res.message);
      setSimulatedToken(null);
      setPassword('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Reset failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-blue-200/80 dark:border-slate-700 rounded-lg p-7 sm:p-8 flex flex-col justify-center h-full shadow-sm">
      <div className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-300 mb-1.5">
          Patient Portal
        </p>
        <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
          {mode === 'login' && 'User Login'}
          {mode === 'register' && 'Create User Account'}
          {mode === 'forgot' && 'Reset Password'}
          {mode === 'reset' && 'Set New Password'}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          {mode === 'login' &&
            'Sign in with your patient account to book doctor appointments and view your visits.'}
          {mode === 'register' &&
            'Register your personal account to browse doctors, check availability, and schedule care.'}
          {mode === 'forgot' && 'Enter your patient email address to receive a reset token.'}
          {mode === 'reset' && 'Enter your token and choose a strong new password.'}
        </p>
      </div>

      {(mode === 'login' || mode === 'register') && (
        <div className="grid grid-cols-2 gap-1 p-1 bg-blue-50 dark:bg-slate-800 border border-blue-100 dark:border-slate-700 rounded-md mb-5">
          <button
            type="button"
            onClick={() => {
              clearFeedback();
              setMode('login');
            }}
            className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
              mode === 'login'
                ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-200 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            User Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              clearFeedback();
              setMode('register');
            }}
            className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
              mode === 'register'
                ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-200 shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            New User Register
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 p-3 text-sm text-red-800 bg-red-50 border border-red-200 rounded-md"
        >
          {error}
        </div>
      )}

      {statusMsg && (
        <div className="mb-4 p-3 text-sm text-sky-900 bg-sky-50 border border-sky-200 rounded-md">
          {statusMsg}
          {simulatedToken && (
            <p className="mt-1 text-xs font-mono break-all">Demo Mode Token: {simulatedToken}</p>
          )}
        </div>
      )}

      {mode === 'login' && (
        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label htmlFor="user-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              Email address
            </label>
            <input
              id="user-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="user-password" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="user-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleCapsLock}
                onKeyUp={handleCapsLock}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2.5 pr-10 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none transition-shadow"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <CapsLockHint visible={capsLockOn} />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberEmail}
                onChange={(e) => setRememberEmail(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500"
              />
              Remember email on this device
            </label>
            <button
              type="button"
              onClick={() => {
                clearFeedback();
                setMode('forgot');
              }}
              className="hover:text-blue-700 dark:hover:text-blue-300 font-medium cursor-pointer"
            >
              Forgot password?
            </button>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 active:scale-[0.99] disabled:opacity-50 rounded-md transition-all cursor-pointer"
          >
            {busy ? 'Signing in…' : 'Sign In as Patient'}
          </button>
        </form>
      )}

      {mode === 'register' && (
        <form onSubmit={handleRegister} className="space-y-3.5">
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
              Full name
            </label>
            <input
              id="reg-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Email address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="reg-mobile" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Mobile number
              </label>
              <input
                id="reg-mobile"
                type="tel"
                required
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="9876543210"
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none tabular-nums"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Date of birth (optional)
              </label>
              <input
                id="reg-dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="reg-gender" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
                Gender (optional)
              </label>
              <select
                id="reg-gender"
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:border-blue-600 focus:outline-none"
              >
                <option value="">Prefer not to say</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
              Password
            </label>
            <div className="relative">
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={handleCapsLock}
                onKeyUp={handleCapsLock}
                placeholder="Min 8 chars, upper, lower, number"
                className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none transition-shadow"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <CapsLockHint visible={capsLockOn} />
            <PasswordStrengthMeter password={password} />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            {busy ? 'Creating account…' : 'Create User Account'}
          </button>
        </form>
      )}

      {mode === 'forgot' && (
        <form onSubmit={handleForgot} className="space-y-4">
          <div>
            <label htmlFor="fp-email" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              Registered patient email
            </label>
            <input
              id="fp-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            Request Reset Token
          </button>
          <button
            type="button"
            onClick={() => {
              clearFeedback();
              setMode('login');
            }}
            className="w-full text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          >
            Back to User Login
          </button>
        </form>
      )}

      {mode === 'reset' && (
        <form onSubmit={handleReset} className="space-y-4">
          <div>
            <label htmlFor="rp-token" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              Reset token
            </label>
            <input
              id="rp-token"
              type="text"
              required
              value={resetToken}
              onChange={(e) => setResetToken(e.target.value)}
              placeholder="Paste reset token"
              className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 font-mono focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="rp-password" className="block text-sm font-medium text-slate-700 dark:text-slate-200 mb-1">
              New password
            </label>
            <div className="relative">
              <input
                id="rp-password"
                type={showNewPassword ? 'text' : 'password'}
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                onKeyDown={handleCapsLock}
                onKeyUp={handleCapsLock}
                placeholder="Min 8 chars, upper, lower, number"
                className="w-full px-3 py-2 pr-10 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:border-blue-600 focus:outline-none transition-shadow"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((prev) => !prev)}
                aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 px-3 flex items-center text-slate-500 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-300 cursor-pointer"
              >
                {showNewPassword ? (
                  <EyeOff className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <Eye className="w-4 h-4" aria-hidden="true" />
                )}
              </button>
            </div>
            <CapsLockHint visible={capsLockOn} />
            <PasswordStrengthMeter password={newPassword} />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md transition-colors cursor-pointer"
          >
            Update Password
          </button>
        </form>
      )}
    </div>
  );
}
