import type { ReactNode } from 'react';
import type { AuthUser, HospitalSettings } from '../lib/types';
import { ThemeToggle } from '../lib/theme';

interface PublicLayoutProps {
  settings: HospitalSettings;
  user: AuthUser | null;
  currentPath: string;
  onNavigate: (path: string) => void;
  children: ReactNode;
}

export function PublicLayout({
  settings,
  user,
  currentPath,
  onNavigate,
  children,
}: PublicLayoutProps) {
  const go = (e: React.MouseEvent<HTMLAnchorElement>, path: string) => {
    e.preventDefault();
    if (path.startsWith('#')) {
      const target = document.querySelector(path);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth' });
        return;
      }
      onNavigate('/');
      setTimeout(() => {
        document.querySelector(path)?.scrollIntoView({ behavior: 'smooth' });
      }, 120);
      return;
    }
    onNavigate(path);
  };

  const primaryHref = user ? (user.role === 'admin' ? '/admin' : '/patient') : '/login';
  const primaryLabel = user
    ? user.role === 'admin'
      ? 'Dashboard'
      : 'My Portal'
    : 'User Login';

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 transition-colors">
      {/* Clean 3-zone top bar: ROYALS Hospital — nav links — theme + primary action */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <a
            href="/"
            onClick={(e) => go(e, '/')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            {settings.hospitalName}
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="/"
              onClick={(e) => go(e, '/')}
              className={`hover:text-sky-700 transition-colors whitespace-nowrap shrink-0 ${
                currentPath === '/' ? 'text-sky-700' : ''
              }`}
            >
              Home
            </a>
            <a
              href="/doctors"
              onClick={(e) => go(e, '/doctors')}
              className={`hover:text-sky-700 transition-colors whitespace-nowrap shrink-0 ${
                currentPath === '/doctors' ? 'text-sky-700' : ''
              }`}
            >
              Doctors
            </a>
            <a
              href="/analytics"
              onClick={(e) => go(e, '/analytics')}
              className={`hover:text-blue-700 dark:hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 ${
                currentPath === '/analytics' ? 'text-blue-700 dark:text-blue-300' : ''
              }`}
            >
              Analytics
            </a>
            <a
              href="/support"
              onClick={(e) => go(e, '/support')}
              className={`hover:text-sky-700 transition-colors whitespace-nowrap shrink-0 ${
                currentPath === '/support' ? 'text-sky-700' : ''
              }`}
            >
              Support
            </a>
            <a
              href="#contact"
              onClick={(e) => go(e, '#contact')}
              className="hover:text-sky-700 transition-colors whitespace-nowrap shrink-0"
            >
              Contact
            </a>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <a
              href={primaryHref}
              onClick={(e) => go(e, primaryHref)}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              {primaryLabel}
            </a>
          </div>
        </div>
      </header>

      <main className="flex-1">{children}</main>

      <footer id="contact" className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 mt-16 no-print">
        <div className="max-w-6xl mx-auto px-6 py-12 grid grid-cols-1 md:grid-cols-3 gap-8 text-sm text-slate-600 dark:text-slate-300">
          <div className="space-y-2">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {settings.hospitalName}
            </h2>
            <p className="max-w-md leading-relaxed">{settings.tagline}</p>
            <p className="text-slate-500 dark:text-slate-400 pt-1">{settings.consultationHours}</p>
          </div>

          <div className="space-y-2">
            <h3 className="font-medium text-slate-900 dark:text-white">Contact Details</h3>
            {user?.role === 'admin' && settings.officialEmail ? (
              <p>Hospital Email (Admin Only): {settings.officialEmail}</p>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hospital official email is private to the administrator. Use Helpdesk for inquiries.
              </p>
            )}
            <p className="tabular-nums">Mobile: {settings.phone}</p>
            {settings.receptionPhone && (
              <p className="tabular-nums">Reception: {settings.receptionPhone}</p>
            )}
            <p className="tabular-nums">Emergency: {settings.emergencyPhone}</p>
            {settings.address && (
              <p className="text-slate-600 dark:text-slate-300 pt-1">
                Address: {settings.address}
                {settings.city ? `, ${settings.city}` : ''}
              </p>
            )}
          </div>

          <div className="space-y-2 flex flex-col items-start">
            <h3 className="font-medium text-slate-900">Quick Links</h3>
            <a
              href="/doctors"
              onClick={(e) => go(e, '/doctors')}
              className="hover:text-sky-700 transition-colors"
            >
              Doctor Directory
            </a>
            <a
              href="/analytics"
              onClick={(e) => go(e, '/analytics')}
              className="hover:text-blue-700 dark:hover:text-blue-300 transition-colors"
            >
              Hospital Analytics
            </a>
            <a
              href="/support"
              onClick={(e) => go(e, '/support')}
              className="hover:text-sky-700 transition-colors"
            >
              Helpdesk & Reviews
            </a>
            <a
              href="/login"
              onClick={(e) => go(e, '/login')}
              className="hover:text-sky-700 transition-colors"
            >
              User Login / Register
            </a>
            <a
              href="/admin/login"
              onClick={(e) => go(e, '/admin/login')}
              className="text-slate-500 hover:text-slate-900 transition-colors"
            >
              Admin Login
            </a>
          </div>
        </div>
        <div className="border-t border-slate-100 dark:border-slate-800 py-4 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
          {settings.hospitalName} · Tirupati
        </div>
      </footer>
    </div>
  );
}
