import type { AuthUser, HospitalSettings } from '../lib/types';
import { RoleLoginSwitch } from '../components/RoleLoginSwitch';
import heroHospitalImg from '../assets/images/hero_hospital_exterior_1798036623955.jpg';

interface HomePageProps {
  settings: HospitalSettings;
  onAuthenticated: (user: AuthUser, simulatedVerificationToken?: string) => void;
  onNavigate: (path: string) => void;
}

export function HomePage({ settings, onAuthenticated }: HomePageProps) {
  return (
    <div>
      {/* Hero section: Hospital Photo on LEFT, Unified Login on RIGHT */}
      <section className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-6xl mx-auto px-6 py-10 lg:py-14 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* LEFT: Full-bleed sunlit hospital photo with measured contrast scrim */}
          <div className="lg:col-span-7 relative rounded-lg overflow-hidden border border-slate-200 dark:border-slate-700 min-h-[380px] lg:min-h-[520px] bg-gradient-to-br from-blue-50 to-slate-100 dark:from-slate-800 dark:to-slate-900">
            <img
              src={heroHospitalImg}
              alt={`${settings.hospitalName} building exterior`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/45 to-transparent pt-24 px-7 pb-7 sm:px-8 sm:pb-8 text-white">
              <h1
                className="font-display text-3xl sm:text-4xl font-bold tracking-tight leading-tight"
                style={{ textWrap: 'balance' }}
              >
                {settings.hospitalName}
              </h1>
              <div className="mt-3 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs sm:text-sm text-sky-100 tabular-nums">
                <span>Emergency: {settings.emergencyPhone}</span>
                {settings.receptionPhone && (
                  <span>Reception: {settings.receptionPhone}</span>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT: User / Admin role login switcher */}
          <div className="lg:col-span-5">
            <RoleLoginSwitch onAuthenticated={onAuthenticated} />
          </div>
        </div>
      </section>
    </div>
  );
}
