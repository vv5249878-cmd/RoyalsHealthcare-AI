import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './lib/api';
import type { AuthUser, Doctor, HospitalSettings } from './lib/types';
import { PublicLayout } from './components/PublicLayout';
import { HomePage } from './pages/HomePage';
import { DoctorsPage } from './pages/DoctorsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { SupportAndReviewsPage } from './pages/SupportAndReviewsPage';
import { PatientLoginPage } from './pages/PatientLoginPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { PatientPortal } from './pages/PatientPortal';
import { AdminPortal } from './pages/AdminPortal';
import { ThemeProvider } from './lib/theme';
import { FloatingAiAssistant } from './components/FloatingAiAssistant';

const DEFAULT_SETTINGS: HospitalSettings = {
  hospitalName: 'ROYALS Hospital',
  tagline: 'Trusted outpatient consultations, inpatient rooms, and coordinated patient care.',
  address: 'AITS road, Venkatapuram, Tirupati 517501',
  city: '',
  phone: '9876543210',
  receptionPhone: '9848956849',
  emergencyPhone: '8688593855',
  officialEmail: '',
  upiId: 'royalshospital@upi',
  consultationHours: 'Mon–Sat, 09:00 AM – 06:00 PM',
  logoPath: null,
  smtpConfigured: false,
  razorpayConfigured: false,
};

const IS_GITHUB_PAGES =
  typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io');

function readRoutePath(): string {
  if (IS_GITHUB_PAGES) {
    const raw = window.location.hash.replace(/^#/, '');
    return raw.startsWith('/') ? raw : '/';
  }
  return window.location.pathname || '/';
}

function writeRoutePath(nextPath: string, replace = false): void {
  if (IS_GITHUB_PAGES) {
    const targetHash = nextPath === '/' ? '#/' : `#${nextPath}`;
    if (window.location.hash !== targetHash) {
      if (replace) {
        window.history.replaceState({}, '', targetHash);
      } else {
        window.history.pushState({}, '', targetHash);
      }
    }
    return;
  }
  if (window.location.pathname !== nextPath) {
    if (replace) {
      window.history.replaceState({}, '', nextPath);
    } else {
      window.history.pushState({}, '', nextPath);
    }
  }
}

export default function App() {
  const [path, setPath] = useState<string>(() => readRoutePath());
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [settings, setSettings] = useState<HospitalSettings>(DEFAULT_SETTINGS);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [pendingDoctorId, setPendingDoctorId] = useState<number | null>(null);
  const [simulatedVerifyToken, setSimulatedVerifyToken] = useState<string | null>(null);
  const [externalPortalTab, setExternalPortalTab] = useState<string | null>(null);
  const [portalRefreshTick, setPortalRefreshTick] = useState(0);

  const navigate = useCallback((nextPath: string) => {
    writeRoutePath(nextPath, false);
    setPath(nextPath);
    window.scrollTo({ top: 0 });
  }, []);

  useEffect(() => {
    const onRouteChange = () => setPath(readRoutePath());
    window.addEventListener('popstate', onRouteChange);
    window.addEventListener('hashchange', onRouteChange);
    return () => {
      window.removeEventListener('popstate', onRouteChange);
      window.removeEventListener('hashchange', onRouteChange);
    };
  }, []);

  const loadSettings = useCallback(async () => {
    try {
      const s = await apiRequest<HospitalSettings>('/api/public/settings');
      setSettings(s);
    } catch {
      // keep defaults
    }
  }, []);

  const loadDoctors = useCallback(async () => {
    try {
      const res = await apiRequest<{ doctors: Doctor[] }>('/api/public/doctors');
      setDoctors(res.doctors);
    } catch {
      // keep empty
    }
  }, []);

  const loadMe = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUser | null }>('/api/auth/me');
      setUser(res.user);
    } catch {
      setUser(null);
    } finally {
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void Promise.all([loadSettings(), loadDoctors(), loadMe()]);
  }, [loadSettings, loadDoctors, loadMe]);

  const handleAuthenticated = useCallback(
    (authed: AuthUser, simToken?: string) => {
      setUser(authed);
      if (simToken) setSimulatedVerifyToken(simToken);
      if (authed.role === 'admin') {
        navigate('/admin');
      } else {
        navigate('/patient');
      }
    },
    [navigate]
  );

  // Never show login pages again while authenticated as admin or patient
  const isLoginOrHomePath =
    path === '/' || path === '/login' || path === '/register' || path === '/admin/login';

  useEffect(() => {
    if (!authReady || !user) return;
    if (isLoginOrHomePath) {
      const target = user.role === 'admin' ? '/admin' : '/patient';
      writeRoutePath(target, true);
      setPath(target);
    }
  }, [authReady, user, isLoginOrHomePath]);

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setPendingDoctorId(null);
    setSimulatedVerifyToken(null);
    navigate('/');
  };

  if (!authReady) {
    return (
      <ThemeProvider>
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500 dark:text-slate-400">
          Loading {settings.hospitalName}…
        </div>
      </ThemeProvider>
    );
  }

  const aiWidget = (
    <FloatingAiAssistant
      user={user}
      doctors={doctors}
      onNavigatePath={navigate}
      onPortalNavigate={(tab) => setExternalPortalTab(tab)}
      onActionCompleted={() => {
        setPortalRefreshTick((n) => n + 1);
        void loadDoctors();
      }}
    />
  );

  // Authenticated Admin portal
  if (user && (path === '/admin' || (user.role === 'admin' && isLoginOrHomePath))) {
    return (
      <ThemeProvider>
        <AdminPortal
          user={user}
          settings={settings}
          externalTab={externalPortalTab}
          refreshTick={portalRefreshTick}
          onClearExternalTab={() => setExternalPortalTab(null)}
          onSettingsUpdated={() => void loadSettings()}
          onDoctorsUpdated={() => void loadDoctors()}
          onUserUpdated={() => void loadMe()}
          onLogout={() => void handleLogout()}
        />
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Authenticated Patient portal
  if (user && (path === '/patient' || (user.role === 'patient' && isLoginOrHomePath))) {
    return (
      <ThemeProvider>
        <PatientPortal
          user={user}
          settings={settings}
          doctors={doctors}
          initialDoctorId={pendingDoctorId}
          externalTab={externalPortalTab}
          refreshTick={portalRefreshTick}
          onClearExternalTab={() => setExternalPortalTab(null)}
          simulatedVerificationToken={simulatedVerifyToken}
          onClearSimulatedToken={() => setSimulatedVerifyToken(null)}
          onLogout={() => void handleLogout()}
          onUserUpdated={() => void loadMe()}
        />
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Separate Admin Login page (dark executive navy theme, full viewport)
  if (path === '/admin/login' || path === '/admin') {
    return (
      <ThemeProvider>
        <AdminLoginPage
          settings={settings}
          onAuthenticated={(authed) => handleAuthenticated(authed)}
          onNavigate={navigate}
        />
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Public Doctors Directory
  if (path === '/doctors') {
    return (
      <ThemeProvider>
        <PublicLayout settings={settings} user={user} currentPath={path} onNavigate={navigate}>
          <DoctorsPage
            doctors={doctors}
            user={user}
            onNavigate={navigate}
            onBookDoctor={(id) => setPendingDoctorId(id)}
          />
        </PublicLayout>
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Public aggregate-only Hospital Analytics (accessible right beside Doctors)
  if (path === '/analytics') {
    return (
      <ThemeProvider>
        <PublicLayout settings={settings} user={user} currentPath={path} onNavigate={navigate}>
          <AnalyticsPage settings={settings} user={user} onNavigate={navigate} />
        </PublicLayout>
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Public Helpdesk, Support & Patient Reviews page
  if (path === '/support') {
    return (
      <ThemeProvider>
        <PublicLayout settings={settings} user={user} currentPath={path} onNavigate={navigate}>
          <SupportAndReviewsPage settings={settings} user={user} onNavigate={navigate} />
        </PublicLayout>
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Separate Patient / User Login & Registration page (bright daylight clinical theme)
  if (path === '/login' || path === '/register' || path === '/patient') {
    return (
      <ThemeProvider>
        <PublicLayout settings={settings} user={user} currentPath={path} onNavigate={navigate}>
          <PatientLoginPage
            settings={settings}
            defaultTab={path === '/register' ? 'register' : 'login'}
            onAuthenticated={handleAuthenticated}
            onNavigate={navigate}
          />
        </PublicLayout>
        {aiWidget}
      </ThemeProvider>
    );
  }

  // Homepage (logged out): Hospital photo left, User/Admin login right
  return (
    <ThemeProvider>
      <PublicLayout settings={settings} user={user} currentPath={path} onNavigate={navigate}>
        <HomePage
          settings={settings}
          onAuthenticated={handleAuthenticated}
          onNavigate={navigate}
        />
      </PublicLayout>
      {aiWidget}
    </ThemeProvider>
  );
}
