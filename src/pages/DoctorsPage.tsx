import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { AuthUser, Doctor } from '../lib/types';
import { formatINR } from '../shared/healthcareRules';

interface DoctorsPageProps {
  doctors: Doctor[];
  user: AuthUser | null;
  onNavigate: (path: string) => void;
  onBookDoctor: (doctorId: number) => void;
}

export function DoctorsPage({ doctors, user, onNavigate, onBookDoctor }: DoctorsPageProps) {
  const [search, setSearch] = useState('');
  const [specialization, setSpecialization] = useState('All');

  const specializations = useMemo(() => {
    const unique = new Set(doctors.map((d) => d.specialization));
    return ['All', ...Array.from(unique).sort()];
  }, [doctors]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return doctors.filter((doc) => {
      const matchSpec = specialization === 'All' || doc.specialization === specialization;
      const matchQ =
        !q ||
        doc.full_name.toLowerCase().includes(q) ||
        doc.specialization.toLowerCase().includes(q) ||
        doc.department.toLowerCase().includes(q);
      return matchSpec && matchQ;
    });
  }, [doctors, search, specialization]);

  const handleBook = (doctorId: number) => {
    if (!user || user.role !== 'patient') {
      onBookDoctor(doctorId);
      onNavigate('/login');
      return;
    }
    onBookDoctor(doctorId);
    onNavigate('/patient');
  };

  return (
    <section className="max-w-6xl mx-auto px-6 py-12">
      <div className="mb-8">
        <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Doctor Directory
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Confirmed and active specialists currently accepting appointments at our hospital.
        </p>
      </div>

      {doctors.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-2">
          <h2 className="font-display text-base font-semibold text-slate-900">
            No doctor profiles uploaded yet
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            Doctor details and consultation schedules are managed directly by the hospital
            administrator and will appear here once published.
          </p>
        </div>
      ) : (
        <>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-8">
            <div className="relative w-full md:max-w-sm">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <label htmlFor="doctor-search" className="sr-only">
                Search doctors by name or department
              </label>
              <input
                id="doctor-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by doctor name or specialty…"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:border-sky-600"
              />
            </div>

            <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-md">
              {specializations.map((spec) => (
                <button
                  key={spec}
                  type="button"
                  onClick={() => setSpecialization(spec)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                    specialization === spec
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {spec}
                </button>
              ))}
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
              <p className="text-sm text-slate-600">No doctors matched your current search criteria.</p>
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setSpecialization('All');
                }}
                className="mt-4 px-4 py-2 text-xs font-medium text-sky-700 border border-sky-200 rounded-md hover:bg-sky-50"
              >
                Reset Filters
              </button>
            </div>
          ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filtered.map((doc) => {
            const initials = doc.full_name
              .replace(/^Dr\.\s*/i, '')
              .split(' ')
              .slice(0, 2)
              .map((n) => n[0])
              .join('');
            return (
              <article
                key={doc.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-6 flex flex-col sm:flex-row gap-5"
              >
                <div className="w-24 h-24 rounded-md overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0 flex items-center justify-center border border-slate-200 dark:border-slate-700">
                  {doc.avatar_path ? (
                    <img
                      src={doc.avatar_path}
                      alt={doc.full_name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <span className="font-display text-2xl font-semibold text-blue-800 dark:text-blue-300">
                      {initials}
                    </span>
                  )}
                </div>

                <div className="flex-1 flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-medium text-blue-700 dark:text-blue-400">
                        {doc.specialization} · {doc.department}
                      </p>
                      <span
                        className={`text-xs font-semibold whitespace-nowrap ${
                          doc.is_in_operation === 1
                            ? 'text-rose-700 dark:text-rose-400'
                            : doc.availability_status === 'Busy'
                              ? 'text-amber-700 dark:text-amber-400'
                              : doc.availability_status === 'Not Attended'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {doc.is_in_operation === 1 ? 'In Operation' : doc.availability_status || 'Active'}
                      </span>
                    </div>
                    <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                      {doc.full_name}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {doc.qualifications} · {doc.experience_years} years experience
                    </p>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mt-2 leading-relaxed">{doc.bio}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
                      Days: {doc.available_days} · Hours: {doc.start_time}–{doc.end_time}
                    </p>
                    {doc.is_in_operation === 1 && (
                      <div className="mt-3 p-3 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-900 dark:text-rose-100 space-y-1">
                        <p className="font-semibold">
                          Currently in Operation{doc.operation_room ? ` · ${doc.operation_room}` : ''}
                        </p>
                        {doc.operation_details && <p>{doc.operation_details}</p>}
                        {(doc.operation_start_time || doc.operation_expected_end) && (
                          <p className="tabular-nums text-rose-800 dark:text-rose-200">
                            {doc.operation_start_time ? `Started: ${doc.operation_start_time}` : ''}
                            {doc.operation_start_time && doc.operation_expected_end ? ' · ' : ''}
                            {doc.operation_expected_end ? `Expected Return: ${doc.operation_expected_end}` : ''}
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-4">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                      {formatINR(doc.consultation_fee)} consultation
                    </span>
                    <button
                      type="button"
                      disabled={doc.availability_status === 'Not Attended'}
                      onClick={() => handleBook(doc.id)}
                      className={`px-4 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        doc.availability_status === 'Not Attended'
                          ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                          : 'text-white bg-sky-600 hover:bg-sky-700'
                      }`}
                    >
                      {doc.availability_status === 'Not Attended'
                        ? 'Not Attended'
                        : doc.is_in_operation === 1
                          ? 'Book Later Slot'
                          : doc.availability_status === 'Busy'
                            ? 'Request Slot (Busy)'
                            : 'Book Appointment'}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
          )}
        </>
      )}
    </section>
  );
}
