import { CalendarCheck, Clock, Shield } from 'lucide-react';
import type { AuthUser, HospitalSettings } from '../lib/types';
import { RoleLoginSwitch } from '../components/RoleLoginSwitch';

interface PatientLoginPageProps {
  settings: HospitalSettings;
  defaultTab?: 'login' | 'register';
  onAuthenticated: (user: AuthUser, simulatedVerificationToken?: string) => void;
  onNavigate: (path: string) => void;
}

/**
 * Dedicated User / Patient Login & Registration page (/login, /register).
 * Bright daylight sky-and-white clinical theme distinct from the dark Admin Login page.
 */
export function PatientLoginPage({
  settings,
  defaultTab = 'login',
  onAuthenticated,
  onNavigate,
}: PatientLoginPageProps) {
  return (
    <section className="bg-gradient-to-br from-sky-50 via-white to-slate-100 border-b border-slate-200">
      <div className="max-w-5xl mx-auto px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        {/* Bright patient welcome panel */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-700">
              {settings.hospitalName} · Patient Access
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900">
              Book appointments and track your visits with ease.
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-md">
              Every patient can create their own personal account to browse confirmed doctors,
              check real-time availability, manage bookings, and view billing statements.
            </p>
          </div>

          <ul className="space-y-3.5 text-sm text-slate-700">
            <li className="flex items-start gap-3">
              <CalendarCheck className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>View live doctor availability (Active, Busy, or Not Attended) before booking.</span>
            </li>
            <li className="flex items-start gap-3">
              <Clock className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Instant slot selection with automatic double-booking prevention.</span>
            </li>
            <li className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Your medical visits, room details, and bills stay private to your account.</span>
            </li>
          </ul>

          <div className="pt-2 text-xs text-slate-500">
            Need help? Call Reception:{' '}
            <span className="font-medium text-slate-700 tabular-nums">
              {settings.receptionPhone || settings.phone}
            </span>{' '}
            or Emergency:{' '}
            <span className="font-medium text-slate-700 tabular-nums">
              {settings.emergencyPhone}
            </span>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onNavigate('/doctors')}
              className="text-xs font-medium text-sky-700 hover:underline"
            >
              Browse Doctor Directory →
            </button>
          </div>
        </div>

        {/* Role Login Switcher: User (daylight) / Admin (dark navy) */}
        <div className="lg:col-span-6">
          <RoleLoginSwitch
            onAuthenticated={onAuthenticated}
            defaultRole="user"
            defaultPatientTab={defaultTab}
          />
        </div>
      </div>
    </section>
  );
}
