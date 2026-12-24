import { ArrowLeft, ShieldCheck } from 'lucide-react';
import type { AuthUser, HospitalSettings } from '../lib/types';
import { AdminLoginCard } from '../components/AdminLoginCard';

interface AdminLoginPageProps {
  settings: HospitalSettings;
  onAuthenticated: (user: AuthUser) => void;
  onNavigate: (path: string) => void;
}

/**
 * Standalone full-viewport dark executive navy page for /admin/login.
 * Reuses AdminLoginCard so permanent hospital/clinic email rules stay identical everywhere.
 */
export function AdminLoginPage({ settings, onAuthenticated, onNavigate }: AdminLoginPageProps) {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="max-w-5xl mx-auto px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="font-display text-base font-bold tracking-tight text-white flex items-center gap-2.5 whitespace-nowrap"
          >
            <ShieldCheck className="w-5 h-5 text-sky-400" aria-hidden="true" />
            <span>{settings.hospitalName}</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            User Login
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12 bg-[radial-gradient(ellipse_at_top,_rgba(14,165,233,0.12),_transparent_55%)]">
        <div className="w-full max-w-md">
          <AdminLoginCard onAuthenticated={onAuthenticated} />
        </div>
      </main>
    </div>
  );
}
