import { useState } from 'react';
import { ShieldCheck, UserRound } from 'lucide-react';
import type { AuthUser } from '../lib/types';
import { PatientLoginCard } from './PatientLoginCard';
import { AdminLoginCard } from './AdminLoginCard';

interface RoleLoginSwitchProps {
  onAuthenticated: (user: AuthUser, simulatedVerificationToken?: string) => void;
  defaultRole?: 'user' | 'admin';
  defaultPatientTab?: 'login' | 'register';
}

/**
 * Presents crisp User vs Admin options while logging in, switching immediately
 * between the bright daylight clinical User theme and dark executive navy Admin theme.
 */
export function RoleLoginSwitch({
  onAuthenticated,
  defaultRole = 'user',
  defaultPatientTab = 'login',
}: RoleLoginSwitchProps) {
  const [role, setRole] = useState<'user' | 'admin'>(defaultRole);

  return (
    <div className="flex flex-col h-full gap-3">
      <div
        role="group"
        aria-label="Choose login account type"
        className="grid grid-cols-2 gap-1 p-1 bg-slate-200/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg"
      >
        <button
          type="button"
          aria-pressed={role === 'user'}
          onClick={() => setRole('user')}
          className={`py-2.5 px-3 text-xs font-semibold rounded-md transition-all duration-200 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            role === 'user'
              ? 'bg-white dark:bg-slate-900 text-blue-700 dark:text-blue-300 shadow-sm ring-1 ring-blue-200 dark:ring-blue-700'
              : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/60'
          }`}
        >
          <UserRound className="w-3.5 h-3.5" aria-hidden="true" />
          User Login
        </button>
        <button
          type="button"
          aria-pressed={role === 'admin'}
          onClick={() => setRole('admin')}
          className={`py-2.5 px-3 text-xs font-semibold rounded-md transition-all duration-200 inline-flex items-center justify-center gap-1.5 cursor-pointer ${
            role === 'admin'
              ? 'bg-blue-700 dark:bg-blue-600 text-white shadow-sm ring-1 ring-blue-800 dark:ring-blue-500'
              : 'text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-white/60 dark:hover:bg-slate-700/60'
          }`}
        >
          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
          Admin Login
        </button>
      </div>

      <div key={role} className="flex-1 transition-all duration-200">
        {role === 'user' ? (
          <PatientLoginCard
            onAuthenticated={onAuthenticated}
            defaultTab={defaultPatientTab}
          />
        ) : (
          <AdminLoginCard onAuthenticated={onAuthenticated} />
        )}
      </div>
    </div>
  );
}
