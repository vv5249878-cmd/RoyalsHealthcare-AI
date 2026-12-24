import { useState } from 'react';
import { Download, Filter, RefreshCw } from 'lucide-react';
import { downloadProtectedFile } from '../lib/api';
import type { Doctor, ExtendedHospitalAnalytics } from '../lib/types';
import { formatINR } from '../shared/healthcareRules';
import { HospitalChart } from './HospitalChart';

type AnalyticsSubTab =
  | 'overview'
  | 'patients'
  | 'appointments'
  | 'revenue'
  | 'doctors'
  | 'operations'
  | 'reports';

export interface AnalyticsFilters {
  range: 'all' | 'today' | '7d' | '30d' | 'custom';
  dateFrom: string;
  dateTo: string;
  doctorId: string;
  status: string;
}

interface AdminAnalyticsSectionProps {
  analytics: ExtendedHospitalAnalytics;
  doctors: Doctor[];
  filters: AnalyticsFilters;
  onFiltersChange: (next: AnalyticsFilters) => void;
  onOpenOperations: () => void;
  flash: (type: 'ok' | 'err', text: string) => void;
}

const SUB_TABS: Array<{ id: AnalyticsSubTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'patients', label: 'Patient Analytics' },
  { id: 'appointments', label: 'Appointment Analytics' },
  { id: 'revenue', label: 'Revenue Analytics' },
  { id: 'doctors', label: 'Doctor Analytics' },
  { id: 'operations', label: 'Operation Analytics' },
  { id: 'reports', label: 'Patient Reports' },
];

export function AdminAnalyticsSection({
  analytics,
  doctors,
  filters,
  onFiltersChange,
  onOpenOperations,
  flash,
}: AdminAnalyticsSectionProps) {
  const [sub, setSub] = useState<AnalyticsSubTab>('overview');
  const [reportSearch, setReportSearch] = useState('');

  const s = analytics.summary;
  const mc = analytics.moduleCounts;

  const filteredReports = analytics.patientReports.filter((r) => {
    const q = reportSearch.trim().toLowerCase();
    return (
      !q ||
      r.full_name.toLowerCase().includes(q) ||
      r.email.toLowerCase().includes(q) ||
      r.mobile.toLowerCase().includes(q)
    );
  });

  const exportCsv = async () => {
    try {
      await downloadProtectedFile(
        '/api/admin/reports/patients.csv',
        `royals-patient-reports-${new Date().toISOString().slice(0, 10)}.csv`
      );
      flash('ok', 'Patient reports CSV downloaded.');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Smart Dashboard Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
            <Filter className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Smart Analytics Filters
          </div>
          <button
            type="button"
            onClick={() =>
              onFiltersChange({ range: 'all', dateFrom: '', dateTo: '', doctorId: '', status: 'all' })
            }
            className="text-xs font-medium text-blue-700 dark:text-blue-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" aria-hidden="true" />
            Reset Filters
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            aria-label="Date range filter"
            value={filters.range}
            onChange={(e) =>
              onFiltersChange({ ...filters, range: e.target.value as AnalyticsFilters['range'] })
            }
            className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:border-blue-600"
          >
            <option value="all" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">All Time</option>
            <option value="today" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Today</option>
            <option value="7d" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Last 7 Days</option>
            <option value="30d" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Last 30 Days</option>
            <option value="custom" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Custom Range</option>
          </select>

          <select
            aria-label="Filter by doctor"
            value={filters.doctorId}
            onChange={(e) => onFiltersChange({ ...filters, doctorId: e.target.value })}
            className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:border-blue-600"
          >
            <option value="" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">All Doctors</option>
            {doctors.map((d) => (
              <option key={d.id} value={String(d.id)} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                {d.full_name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by appointment status"
            value={filters.status}
            onChange={(e) => onFiltersChange({ ...filters, status: e.target.value })}
            className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:border-blue-600"
          >
            <option value="all" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">All Statuses</option>
            <option value="Pending" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Pending</option>
            <option value="Confirmed" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Confirmed</option>
            <option value="Completed" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Completed</option>
            <option value="Rescheduled" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Rescheduled</option>
            <option value="Cancelled" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Cancelled</option>
          </select>

          {filters.range === 'custom' && (
            <>
              <input
                type="date"
                aria-label="From date"
                value={filters.dateFrom}
                onChange={(e) => onFiltersChange({ ...filters, dateFrom: e.target.value })}
                className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 tabular-nums"
              />
              <input
                type="date"
                aria-label="To date"
                value={filters.dateTo}
                onChange={(e) => onFiltersChange({ ...filters, dateTo: e.target.value })}
                className="px-3 py-2 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 tabular-nums"
              />
            </>
          )}
        </div>
      </div>

      {/* Analytics Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-700 pb-3">
        {SUB_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSub(t.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              sub === t.id
                ? 'bg-blue-700 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW */}
      {sub === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Booked Appts', value: s.totalBookedAppointments, sub: `${s.uniquePatientsBooked} unique patients` },
              { label: 'Completed Appts', value: s.completedAppointments, sub: `${s.completionRate}% completion rate` },
              { label: 'Operations In Progress', value: s.operationsInProgress, sub: `${s.operationsScheduled} scheduled` },
              { label: 'Paid Revenue', value: formatINR(s.paidRevenue), sub: `${formatINR(s.pendingRevenue)} pending` },
              { label: 'Registered Patients', value: s.totalPatients, sub: `${s.verifiedPatients} verified` },
              { label: 'Active Staff', value: mc.activeStaff, sub: `${mc.totalStaff} total staff` },
              { label: 'Queue Waiting Today', value: mc.queueWaiting, sub: `${mc.queueInConsultation} in consultation` },
              { label: 'Avg Rating / Open Tickets', value: `${mc.avgRating}★`, sub: `${mc.totalReviews} reviews · ${mc.openTickets} tickets` },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{k.value}</p>
                <p className="mt-1 text-xs text-slate-500 tabular-nums">{k.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
                14-Day Appointments: Booked vs Completed
              </h3>
              <HospitalChart
                type="bar"
                height={250}
                labels={analytics.dailyAppointments14d.map((d) => d.date.slice(5))}
                datasets={[
                  { label: 'Booked', data: analytics.dailyAppointments14d.map((d) => d.booked), backgroundColor: '#0284c7' },
                  { label: 'Completed', data: analytics.dailyAppointments14d.map((d) => d.completed), backgroundColor: '#10b981' },
                ]}
                ariaLabel="Booked versus completed appointments chart"
              />
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">
                Recent Hospital Activity
              </h3>
              {analytics.recentActivity.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">No recent activity logged yet.</p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-[250px] overflow-y-auto">
                  {analytics.recentActivity.map((log) => (
                    <div key={log.id} className="py-2.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-slate-900">{log.action.replace(/_/g, ' ')}</span>
                        <span className="text-slate-400 tabular-nums">{log.created_at}</span>
                      </div>
                      <p className="text-slate-600 mt-0.5 truncate">{log.actor_role} · {log.details || log.entity_type}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. PATIENT ANALYTICS */}
      {sub === 'patients' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Patients', value: s.totalPatients },
              { label: 'Verified Accounts', value: s.verifiedPatients },
              { label: 'Active Inpatients', value: s.activeInpatients },
              { label: 'Discharged Patients', value: s.dischargedPatients },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">14-Day New Patient Registrations</h3>
              <HospitalChart
                type="bar"
                height={240}
                labels={analytics.patientAnalytics.registrations14d.map((r) => r.date.slice(5))}
                datasets={[{ label: 'Registrations', data: analytics.patientAnalytics.registrations14d.map((r) => r.count), backgroundColor: '#0284c7' }]}
                ariaLabel="New patient registrations trend"
              />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">Patient Gender Distribution</h3>
              {analytics.patientAnalytics.genderBreakdown.length === 0 ? (
                <p className="text-sm text-slate-500 py-16 text-center">No registered patients yet.</p>
              ) : (
                <HospitalChart
                  type="doughnut"
                  height={240}
                  labels={analytics.patientAnalytics.genderBreakdown.map((g) => g.label)}
                  datasets={[{ label: 'Patients', data: analytics.patientAnalytics.genderBreakdown.map((g) => g.count), backgroundColor: ['#0284c7', '#10b981', '#f59e0b', '#64748b'] }]}
                  ariaLabel="Patient gender breakdown chart"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. APPOINTMENT ANALYTICS */}
      {sub === 'appointments' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              { label: 'Total Booked', value: s.totalBookedAppointments },
              { label: 'Pending', value: s.pendingAppointments },
              { label: 'Confirmed', value: s.confirmedAppointments },
              { label: 'Completed', value: `${s.completedAppointments} (${s.completionRate}%)` },
              { label: 'Cancelled', value: `${s.cancelledAppointments} (${s.cancellationRate}%)` },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">14-Day Booked vs Completed</h3>
              <HospitalChart
                type="bar"
                height={260}
                labels={analytics.dailyAppointments14d.map((d) => d.date.slice(5))}
                datasets={[
                  { label: 'Booked', data: analytics.dailyAppointments14d.map((d) => d.booked), backgroundColor: '#0284c7' },
                  { label: 'Completed', data: analytics.dailyAppointments14d.map((d) => d.completed), backgroundColor: '#10b981' },
                ]}
                ariaLabel="Appointment volume trend"
              />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">Appointments by Status</h3>
              {analytics.appointmentsByStatus.every((x) => x.count === 0) ? (
                <p className="text-sm text-slate-500 py-16 text-center">No matching appointments for current filters.</p>
              ) : (
                <HospitalChart
                  type="doughnut"
                  height={260}
                  labels={analytics.appointmentsByStatus.map((x) => x.status)}
                  datasets={[{ label: 'Appointments', data: analytics.appointmentsByStatus.map((x) => x.count), backgroundColor: ['#f59e0b', '#0284c7', '#64748b', '#10b981', '#0f172a'] }]}
                  ariaLabel="Appointments status chart"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. REVENUE ANALYTICS */}
      {sub === 'revenue' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[
              { label: 'Verified Paid Revenue', value: formatINR(s.paidRevenue) },
              { label: 'Pending Bills Revenue', value: formatINR(s.pendingRevenue) },
              { label: 'Refunded Amount', value: formatINR(s.refundedRevenue) },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-5">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">Revenue by Category (INR)</h3>
              <HospitalChart
                type="bar"
                height={240}
                labels={analytics.revenueAnalytics.byCategory.map((c) => c.category)}
                datasets={[{ label: 'Amount (INR)', data: analytics.revenueAnalytics.byCategory.map((c) => c.total), backgroundColor: '#0284c7' }]}
                ariaLabel="Revenue by category chart"
              />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">Monthly Paid Revenue</h3>
              {analytics.revenueAnalytics.monthlyPaid.length === 0 ? (
                <p className="text-sm text-slate-500 py-16 text-center">No paid bills recorded yet.</p>
              ) : (
                <HospitalChart
                  type="line"
                  height={240}
                  labels={analytics.revenueAnalytics.monthlyPaid.map((m) => m.month)}
                  datasets={[{ label: 'Paid (INR)', data: analytics.revenueAnalytics.monthlyPaid.map((m) => m.total), backgroundColor: '#10b981', borderColor: '#10b981' }]}
                  ariaLabel="Monthly paid revenue chart"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* 5. DOCTOR ANALYTICS */}
      {sub === 'doctors' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total Doctors', value: s.totalDoctors },
              { label: 'Active', value: s.doctorsActive },
              { label: 'Busy', value: s.doctorsBusy },
              { label: 'Not Attended', value: s.doctorsNotAttended },
            ].map((k) => (
              <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-4">
                <p className="text-xs text-slate-500">{k.label}</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{k.value}</p>
              </div>
            ))}
          </div>
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200">
              <h3 className="font-display text-sm font-semibold text-slate-900">Doctor Workload & Performance</h3>
            </div>
            {analytics.doctorWorkload.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No doctors uploaded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-6 py-3 font-medium">Doctor</th>
                      <th className="px-6 py-3 font-medium">Specialization</th>
                      <th className="px-6 py-3 font-medium">Status</th>
                      <th className="px-6 py-3 font-medium text-right">Booked</th>
                      <th className="px-6 py-3 font-medium text-right">Completed</th>
                      <th className="px-6 py-3 font-medium text-right">Pending</th>
                      <th className="px-6 py-3 font-medium text-right">Operations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {analytics.doctorWorkload.map((dw) => (
                      <tr key={dw.id}>
                        <td className="px-6 py-3 font-medium text-slate-900">{dw.full_name}</td>
                        <td className="px-6 py-3 text-slate-600">{dw.specialization}</td>
                        <td className="px-6 py-3 font-medium text-slate-800">{dw.availability_status}</td>
                        <td className="px-6 py-3 text-right tabular-nums">{dw.total_booked}</td>
                        <td className="px-6 py-3 text-right tabular-nums text-emerald-700 font-medium">{dw.completed}</td>
                        <td className="px-6 py-3 text-right tabular-nums">{dw.pending}</td>
                        <td className="px-6 py-3 text-right tabular-nums">{dw.operations_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. OPERATION ANALYTICS */}
      {sub === 'operations' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 flex-1">
              {[
                { label: 'Total Operations', value: s.totalOperations },
                { label: 'In Progress Now', value: s.operationsInProgress },
                { label: 'Scheduled', value: s.operationsScheduled },
                { label: 'Completed', value: s.operationsCompleted },
              ].map((k) => (
                <div key={k.label} className="bg-white border border-slate-200 rounded-lg p-4">
                  <p className="text-xs text-slate-500">{k.label}</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">{k.value}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-5">
              <h3 className="font-display text-sm font-semibold text-slate-900 mb-4">14-Day Surgical Operations</h3>
              <HospitalChart
                type="bar"
                height={240}
                labels={analytics.operationsDaily14d.map((d) => d.date.slice(5))}
                datasets={[
                  { label: 'Total', data: analytics.operationsDaily14d.map((d) => d.total), backgroundColor: '#0f172a' },
                  { label: 'Completed', data: analytics.operationsDaily14d.map((d) => d.completed), backgroundColor: '#10b981' },
                ]}
                ariaLabel="Fourteen day surgical operations trend"
              />
            </div>
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-slate-900">Live & Upcoming Operations</h3>
                <button type="button" onClick={onOpenOperations} className="text-xs font-medium text-sky-700 hover:underline">
                  Manage Operations
                </button>
              </div>
              {analytics.activeOperations.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No operations scheduled or in progress.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {analytics.activeOperations.map((op) => (
                    <div key={op.id} className="px-5 py-3 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{op.procedure_name}</p>
                        <p className="text-slate-500 tabular-nums">{op.patient_name} · {op.doctor_name} · {op.operating_room}</p>
                      </div>
                      <span className="font-medium text-slate-800 shrink-0">{op.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 7. PATIENT REPORTS */}
      {sub === 'reports' && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900">Individual Patient Reports</h3>
              <p className="text-xs text-slate-500">Complete visit, operation, admission, and billing summary per patient.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                placeholder="Search name, email, mobile…"
                value={reportSearch}
                onChange={(e) => setReportSearch(e.target.value)}
                className="px-3 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => void exportCsv()}
                className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                Export CSV
              </button>
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No patient records match your search yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 font-medium">Patient</th>
                    <th className="px-5 py-3 font-medium">Contact</th>
                    <th className="px-5 py-3 font-medium text-right">Visits</th>
                    <th className="px-5 py-3 font-medium text-right">Completed</th>
                    <th className="px-5 py-3 font-medium text-right">Operations</th>
                    <th className="px-5 py-3 font-medium text-right">Admissions</th>
                    <th className="px-5 py-3 font-medium text-right">Billed</th>
                    <th className="px-5 py-3 font-medium text-right">Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredReports.map((r) => (
                    <tr key={r.id}>
                      <td className="px-5 py-3">
                        <p className="font-medium text-slate-900">{r.full_name}</p>
                        <p className="text-xs text-slate-500">{r.gender || 'Unspecified'} · {r.email_verified ? 'Verified' : 'Unverified'}</p>
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-600 tabular-nums">
                        <p>{r.email}</p>
                        <p>{r.mobile}</p>
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">{r.total_appointments}</td>
                      <td className="px-5 py-3 text-right tabular-nums text-emerald-700 font-medium">{r.completed_appointments}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{r.operations_count}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{r.admissions_count}</td>
                      <td className="px-5 py-3 text-right tabular-nums">{formatINR(r.total_billed)}</td>
                      <td className="px-5 py-3 text-right tabular-nums font-medium text-slate-900">{formatINR(r.total_paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
