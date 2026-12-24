import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthUser, HospitalSettings, PublicHospitalAnalytics } from '../lib/types';
import { HospitalChart } from '../components/HospitalChart';

interface AnalyticsPageProps {
  settings: HospitalSettings;
  user: AuthUser | null;
  onNavigate: (path: string) => void;
}

export function AnalyticsPage({ settings, user, onNavigate }: AnalyticsPageProps) {
  const [data, setData] = useState<PublicHospitalAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<PublicHospitalAnalytics>('/api/public/analytics');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load hospital analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const s = data?.summary;

  return (
    <div className="max-w-6xl mx-auto px-6 py-12 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900">
            Hospital Analytics
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Live aggregate operational overview for {settings.hospitalName} covering appointments,
            ongoing surgical operations, doctor availability, and room capacity. No personal patient
            records are displayed on this public view.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
            >
              Open Full Admin Console
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            disabled={loading}
            className="px-3.5 py-2 text-xs font-medium text-sky-700 bg-white border border-sky-200 hover:bg-sky-50 disabled:opacity-50 rounded-md inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="p-4 text-sm text-red-800 bg-red-50 border border-red-200 rounded-lg"
        >
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="h-24 bg-white border border-slate-200 rounded-lg p-4 animate-pulse" />
          ))}
        </div>
      ) : data && s ? (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                label: 'Total Booked Appointments',
                value: s.totalBookedAppointments,
                sub: `${s.todayBooked} booked today`,
              },
              {
                label: 'Completed Appointments',
                value: s.completedAppointments,
                sub: `${s.completionRate}% completion rate · ${s.todayCompleted} today`,
              },
              {
                label: 'Operations In Progress',
                value: s.operationsInProgress,
                sub: `${s.operationsScheduled} scheduled · ${s.totalOperations} total`,
              },
              {
                label: 'Operations Completed',
                value: s.operationsCompleted,
                sub: `${s.operationsCancelled} cancelled`,
              },
              {
                label: 'Active Doctors',
                value: s.doctorsActive,
                sub: `${s.doctorsBusy} busy · ${s.doctorsNotAttended} not attended`,
              },
              {
                label: 'Room Utilization',
                value: `${s.roomUtilizationPct}%`,
                sub: `${s.occupiedRooms} occupied of ${s.totalRooms} total`,
              },
              {
                label: 'Available Rooms',
                value: s.availableRooms,
                sub: `${s.maintenanceRooms} under maintenance`,
              },
              {
                label: 'Pending & Confirmed',
                value: s.pendingAppointments + s.confirmedAppointments,
                sub: `${s.cancelledAppointments} cancelled · ${s.cancellationRate}% rate`,
              },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{kpi.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{kpi.value}</p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                14-Day Appointments: Booked vs Completed
              </h2>
              <HospitalChart
                type="bar"
                height={260}
                labels={data.dailyAppointments14d.map((d) => d.date.slice(5))}
                datasets={[
                  {
                    label: 'Booked',
                    data: data.dailyAppointments14d.map((d) => d.booked),
                    backgroundColor: '#0284c7',
                  },
                  {
                    label: 'Completed',
                    data: data.dailyAppointments14d.map((d) => d.completed),
                    backgroundColor: '#10b981',
                  },
                ]}
                ariaLabel="Fourteen day booked versus completed appointments chart"
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Appointments by Status
              </h2>
              {data.appointmentsByStatus.every((x) => x.count === 0) ? (
                <div className="h-[260px] flex flex-col items-center justify-center text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md bg-slate-50/60">
                  <p className="font-medium text-slate-700">No appointments booked yet</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Status breakdown will appear automatically once patients book appointments.
                  </p>
                </div>
              ) : (
                <HospitalChart
                  type="doughnut"
                  height={260}
                  labels={data.appointmentsByStatus.map((x) => x.status)}
                  datasets={[
                    {
                      label: 'Appointments',
                      data: data.appointmentsByStatus.map((x) => x.count),
                      backgroundColor: ['#f59e0b', '#0284c7', '#10b981', '#0f172a', '#cbd5e1'],
                    },
                  ]}
                  ariaLabel="Appointments by status doughnut chart"
                />
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Operations Monitoring
              </h2>
              {data.operationsByStatus.every((x) => x.count === 0) ? (
                <div className="h-[240px] flex flex-col items-center justify-center text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md bg-slate-50/60">
                  <p className="font-medium text-slate-700">No operations recorded yet</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Scheduled, in-progress, and completed procedures appear here live.
                  </p>
                </div>
              ) : (
                <HospitalChart
                  type="bar"
                  height={240}
                  labels={data.operationsByStatus.map((x) => x.status)}
                  datasets={[
                    {
                      label: 'Operations',
                      data: data.operationsByStatus.map((x) => x.count),
                      backgroundColor: '#0f172a',
                    },
                  ]}
                  ariaLabel="Surgical operations status breakdown chart"
                />
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Doctor Availability Breakdown
              </h2>
              {s.totalDoctors === 0 ? (
                <div className="h-[240px] flex flex-col items-center justify-center text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-md bg-slate-50/60">
                  <p className="font-medium text-slate-700">No doctors added yet</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Active, Busy, and Not Attended counts update as the admin adds doctors.
                  </p>
                </div>
              ) : (
                <HospitalChart
                  type="doughnut"
                  height={240}
                  labels={['Active', 'Busy', 'Not Attended']}
                  datasets={[
                    {
                      label: 'Doctors',
                      data: [s.doctorsActive, s.doctorsBusy, s.doctorsNotAttended],
                      backgroundColor: ['#10b981', '#f59e0b', '#64748b'],
                    },
                  ]}
                  ariaLabel="Doctor availability status doughnut chart"
                />
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg px-6 py-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <span>
              All metrics are calculated live from the {settings.hospitalName} database and update automatically as appointments, doctors, rooms, and operations are recorded.
            </span>
            <span className="tabular-nums shrink-0">
              Updated: {new Date(data.updatedAt).toLocaleString()}
            </span>
          </div>
        </>
      ) : null}
    </div>
  );
}
