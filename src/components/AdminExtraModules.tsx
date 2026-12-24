import { useState, type FormEvent } from 'react';
import { BellRing, CheckCircle2, Plus, Printer, Star, Trash2 } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AdmissionRow,
  Doctor,
  FeedbackRow,
  FeedbackStatus,
  QueuePriority,
  QueueStatus,
  QueueTokenRow,
  StaffRow,
  StaffShift,
  StaffStatus,
  SupportTicketRow,
  TicketStatus,
} from '../lib/types';

interface SectionCommon {
  flash: (type: 'ok' | 'err', text: string) => void;
  reload: () => Promise<void>;
}

const staffStatusClass = (status: StaffStatus): string => {
  if (status === 'Active') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700';
  }
  if (status === 'On Leave') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700';
  }
  return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600';
};

const queueStatusClass = (status: QueueStatus): string => {
  if (status === 'Completed') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700';
  }
  if (status === 'In Consultation') {
    return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700';
  }
  if (status === 'Called') {
    return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-700';
  }
  if (status === 'Waiting') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700';
  }
  return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600';
};

const queuePriorityBadge = (priority: QueuePriority): string => {
  if (priority === 'Urgent') {
    return 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700';
  }
  if (priority === 'Senior Citizen') {
    return 'bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700';
  }
  return 'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600';
};

const ticketStatusClass = (status: TicketStatus): string => {
  if (status === 'Resolved') {
    return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700';
  }
  if (status === 'In Progress') {
    return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700';
  }
  if (status === 'Open') {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700';
  }
  return 'bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-600';
};

// =========================================================================
// 1. STAFF MANAGEMENT
// =========================================================================
export function StaffManagementSection({
  staff,
  flash,
  reload,
}: { staff: StaffRow[] } & SectionCommon) {
  const [showForm, setShowForm] = useState(false);
  const [filterStatus, setFilterStatus] = useState('all');
  const [form, setForm] = useState({
    fullName: '',
    role: 'Staff Nurse',
    department: 'Nursing',
    shift: 'Morning' as StaffShift,
    phone: '',
    email: '',
    status: 'Active' as StaffStatus,
    notes: '',
  });

  const submitStaff = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/staff', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      flash('ok', res.message);
      setForm({ fullName: '', role: 'Staff Nurse', department: 'Nursing', shift: 'Morning', phone: '', email: '', status: 'Active', notes: '' });
      setShowForm(false);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to add staff member.');
    }
  };

  const updateStaff = async (id: number, patch: { status?: StaffStatus; shift?: StaffShift }) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update staff record.');
    }
  };

  const removeStaff = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/staff/${id}`, { method: 'DELETE' });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to remove staff member.');
    }
  };

  const visible = staff.filter((s) => filterStatus === 'all' || s.status === filterStatus);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">Hospital Staff Management</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {staff.filter((s) => s.status === 'Active').length} Active ·{' '}
            {staff.filter((s) => s.status === 'On Leave').length} On Leave · {staff.length} Total
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter staff by status"
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white"
          >
            <option value="all">All Statuses</option>
            <option value="Active">Active</option>
            <option value="On Leave">On Leave</option>
            <option value="Inactive">Inactive</option>
          </select>
          <button
            type="button"
            onClick={() => setShowForm((p) => !p)}
            className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {showForm ? 'Cancel' : 'Add Staff'}
          </button>
        </div>
      </div>

      {showForm && (
        <form onSubmit={submitStaff} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h3 className="font-display text-sm font-semibold text-slate-900">New Staff Member</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <input required placeholder="Full name" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md" />
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
              <option>Staff Nurse</option>
              <option>Head Nurse</option>
              <option>Receptionist</option>
              <option>Pharmacist</option>
              <option>Lab Technician</option>
              <option>Billing Clerk</option>
              <option>Ward Assistant</option>
              <option>Security</option>
              <option>Housekeeping</option>
            </select>
            <input placeholder="Department" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md" />
            <select value={form.shift} onChange={(e) => setForm({ ...form, shift: e.target.value as StaffShift })} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
              <option value="Morning">Morning</option>
              <option value="Evening">Evening</option>
              <option value="Night">Night</option>
              <option value="Rotating">Rotating</option>
            </select>
            <input placeholder="Phone number" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums" />
            <input type="email" placeholder="Email (optional)" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md" />
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as StaffStatus })} className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
              <option value="Active">Active</option>
              <option value="On Leave">On Leave</option>
              <option value="Inactive">Inactive</option>
            </select>
            <input placeholder="Notes (optional)" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="px-3 py-2 text-sm border border-slate-300 rounded-md sm:col-span-2" />
          </div>
          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md">Save Staff Member</button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {visible.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No staff members recorded yet. Click Add Staff to manage nurses, receptionists, lab technicians, and support staff.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Name</th>
                  <th className="px-5 py-3 font-medium">Role</th>
                  <th className="px-5 py-3 font-medium">Department</th>
                  <th className="px-5 py-3 font-medium">Shift</th>
                  <th className="px-5 py-3 font-medium">Contact</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-3 font-medium text-slate-900">{s.full_name}</td>
                    <td className="px-5 py-3 text-slate-700">{s.role}</td>
                    <td className="px-5 py-3 text-slate-600">{s.department}</td>
                    <td className="px-5 py-3">
                      <select
                        aria-label={`Shift for ${s.full_name}`}
                        value={s.shift}
                        onChange={(e) => void updateStaff(s.id, { shift: e.target.value as StaffShift })}
                        className="px-2 py-1 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      >
                        <option value="Morning">Morning</option>
                        <option value="Evening">Evening</option>
                        <option value="Night">Night</option>
                        <option value="Rotating">Rotating</option>
                      </select>
                    </td>
                    <td className="px-5 py-3 text-xs text-slate-600 dark:text-slate-300 tabular-nums">{s.phone || s.email || '—'}</td>
                    <td className="px-5 py-3">
                      <select
                        aria-label={`Status for ${s.full_name}`}
                        value={s.status}
                        onChange={(e) => void updateStaff(s.id, { status: e.target.value as StaffStatus })}
                        className={`px-2.5 py-1 text-xs font-semibold border rounded-md cursor-pointer ${staffStatusClass(s.status)}`}
                      >
                        <option value="Active" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Active</option>
                        <option value="On Leave" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">On Leave</option>
                        <option value="Inactive" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Inactive</option>
                      </select>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button type="button" onClick={() => void removeStaff(s.id)} aria-label={`Remove ${s.full_name}`} className="text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-red-300 p-1 cursor-pointer">
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// =========================================================================
// 2. QUEUE MANAGEMENT
// =========================================================================
export function QueueManagementSection({
  tokens,
  patients,
  doctors,
  flash,
  reload,
}: {
  tokens: QueueTokenRow[];
  patients: Array<Record<string, unknown>>;
  doctors: Doctor[];
} & SectionCommon) {
  const [form, setForm] = useState({
    patientId: '',
    visitorName: '',
    doctorId: '',
    department: 'General Medicine',
    priority: 'Normal' as QueuePriority,
    notes: '',
  });

  const issueToken = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const selectedPat = patients.find((p) => String(p.id) === form.patientId);
      const visitorName = form.visitorName.trim() || String(selectedPat?.full_name || '');
      const res = await apiRequest<{ message: string }>('/api/admin/queue', {
        method: 'POST',
        body: JSON.stringify({
          visitorName,
          patientId: form.patientId ? Number(form.patientId) : null,
          doctorId: form.doctorId ? Number(form.doctorId) : null,
          department: form.department,
          priority: form.priority,
          notes: form.notes,
        }),
      });
      flash('ok', res.message);
      setForm({ patientId: '', visitorName: '', doctorId: '', department: 'General Medicine', priority: 'Normal', notes: '' });
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to issue token.');
    }
  };

  const callNext = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/queue/call-next', { method: 'POST', body: JSON.stringify({}) });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'No patients waiting.');
    }
  };

  const updateStatus = async (id: number, status: QueueStatus) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/queue/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update queue token.');
    }
  };

  const removeToken = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/queue/${id}`, { method: 'DELETE' });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to remove token.');
    }
  };

  const waiting = tokens.filter((t) => t.status === 'Waiting').length;
  const active = tokens.filter((t) => t.status === 'Called' || t.status === 'In Consultation');
  const completed = tokens.filter((t) => t.status === 'Completed').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">OPD Queue Management</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {waiting} Waiting · {active.length} Called / Serving · {completed} Completed today
          </p>
        </div>
        <button
          type="button"
          onClick={() => void callNext()}
          className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5"
        >
          <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
          Call Next Token
        </button>
      </div>

      {active.length > 0 && (
        <div className="bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded-lg p-4 flex flex-wrap items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-wide text-blue-800 dark:text-blue-200">Now Serving:</span>
          {active.map((t) => (
            <div key={t.id} className="bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-700 rounded-md px-3 py-1.5 text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
              <span className="text-blue-700 dark:text-blue-300">{t.token_number}</span> · {t.visitor_name} ({t.status})
            </div>
          ))}
        </div>
      )}

      <form onSubmit={issueToken} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Issue Walk-in / Patient Queue Token
          </h3>
          <span className="text-[11px] font-medium text-blue-700 dark:text-blue-300">
            Live OPD Queue
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <select
            value={form.patientId}
            onChange={(e) => {
              const p = patients.find((x) => String(x.id) === e.target.value);
              setForm({ ...form, patientId: e.target.value, visitorName: p ? String(p.full_name) : form.visitorName });
            }}
            className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            aria-label="Registered patient optional"
          >
            <option value="">Walk-in / Optional Patient</option>
            {patients.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>{String(p.full_name)}</option>
            ))}
          </select>
          <input
            required
            placeholder="Patient / Visitor name"
            value={form.visitorName}
            onChange={(e) => setForm({ ...form, visitorName: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
          />
          <select
            value={form.doctorId}
            onChange={(e) => setForm({ ...form, doctorId: e.target.value })}
            className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100"
            aria-label="Doctor optional"
          >
            <option value="">Any Doctor</option>
            {doctors.map((d) => (
              <option key={d.id} value={String(d.id)}>{d.full_name}</option>
            ))}
          </select>
          <select
            value={form.priority}
            onChange={(e) => setForm({ ...form, priority: e.target.value as QueuePriority })}
            className={`px-3 py-2 text-sm font-medium border rounded-md ${queuePriorityBadge(form.priority)}`}
            aria-label="Queue priority"
          >
            <option value="Normal" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Normal</option>
            <option value="Senior Citizen" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Senior Citizen</option>
            <option value="Urgent" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Urgent</option>
          </select>
          <button
            type="submit"
            className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-md transition-colors cursor-pointer"
          >
            Issue Token
          </button>
        </div>
      </form>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg overflow-hidden">
        {tokens.length === 0 ? (
          <p className="p-6 text-sm text-slate-500 dark:text-slate-400">No queue tokens issued today. Issue a token above to begin managing live OPD waiting order.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 dark:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="px-5 py-3 font-medium">Token</th>
                  <th className="px-5 py-3 font-medium">Patient / Visitor</th>
                  <th className="px-5 py-3 font-medium">Doctor</th>
                  <th className="px-5 py-3 font-medium">Priority</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium text-right">Remove</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {tokens.map((t) => (
                  <tr key={t.id}>
                    <td className="px-5 py-3 font-bold text-blue-700 dark:text-blue-300 tabular-nums">{t.token_number}</td>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{t.visitor_name}</td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-300">{t.doctor_name || t.department}</td>
                    <td className="px-5 py-3">
                      <span className={`inline-block px-2 py-0.5 text-xs font-semibold rounded-md ${queuePriorityBadge(t.priority)}`}>
                        {t.priority}
                      </span>
                    </td>
                    <td className="px-5 py-3">
                      <select
                        aria-label={`Status for token ${t.token_number}`}
                        value={t.status}
                        onChange={(e) => void updateStatus(t.id, e.target.value as QueueStatus)}
                        className={`px-2.5 py-1 text-xs font-semibold border rounded-md cursor-pointer ${queueStatusClass(t.status)}`}
                      >
                        <option value="Waiting" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Waiting</option>
                        <option value="Called" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Called</option>
                        <option value="In Consultation" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">In Consultation</option>
                        <option value="Completed" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Completed</option>
                        <option value="Skipped" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Skipped</option>
                      </select>
                    </td>
                    <td className="px-5 py-3 text-right">
                      <button type="button" onClick={() => void removeToken(t.id)} aria-label={`Remove ${t.token_number}`} className="text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-red-300 p-1 cursor-pointer">
                        <Trash2 className="w-4 h-4" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// =========================================================================
// 3. DISCHARGE MANAGEMENT
// =========================================================================
export function DischargeManagementSection({
  admissions,
  doctors,
  bills = [],
  hospitalName,
  flash,
  reload,
}: {
  admissions: AdmissionRow[];
  doctors: Doctor[];
  bills?: Array<{ id: number; patient_id: number; total_amount: number; payment_status: string; bill_number: string }>;
  hospitalName: string;
} & SectionCommon) {
  const [selectedAdmId, setSelectedAdmId] = useState<number | null>(null);
  const [printAdm, setPrintAdm] = useState<AdmissionRow | null>(null);
  const [form, setForm] = useState({
    dischargedAt: new Date().toISOString().slice(0, 10),
    dischargeCondition: 'Recovered',
    attendingDoctorId: '',
    followUpDate: '',
    dischargeNotes: '',
    createFinalBill: true,
    finalBillAmount: '',
    finalBillDescription: 'Inpatient Room & Discharge Charges',
    finalBillDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
  });

  const active = admissions.filter((a) => a.status === 'Active');
  const discharged = admissions.filter((a) => a.status === 'Discharged');
  const selectedAdmission = active.find((a) => a.id === selectedAdmId) || null;
  const patientPendingBills = selectedAdmission
    ? bills.filter((b) => b.patient_id === selectedAdmission.patient_id && b.payment_status === 'Pending')
    : [];

  const submitDischarge = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAdmId) return;
    try {
      const amountNum = Number(form.finalBillAmount);
      const shouldCreateBill = form.createFinalBill && Number.isFinite(amountNum) && amountNum > 0;
      const res = await apiRequest<{ message: string }>(`/api/admin/admissions/${selectedAdmId}/discharge`, {
        method: 'POST',
        body: JSON.stringify({
          dischargedAt: form.dischargedAt,
          dischargeCondition: form.dischargeCondition,
          attendingDoctorId: form.attendingDoctorId ? Number(form.attendingDoctorId) : null,
          followUpDate: form.followUpDate || null,
          dischargeNotes: form.dischargeNotes,
          createFinalBill: shouldCreateBill,
          finalBillAmount: shouldCreateBill ? amountNum : undefined,
          finalBillDescription: shouldCreateBill ? form.finalBillDescription : undefined,
          finalBillDueDate: shouldCreateBill ? form.finalBillDueDate : undefined,
        }),
      });
      flash('ok', res.message);
      setSelectedAdmId(null);
      setForm({
        dischargedAt: new Date().toISOString().slice(0, 10),
        dischargeCondition: 'Recovered',
        attendingDoctorId: '',
        followUpDate: '',
        dischargeNotes: '',
        createFinalBill: true,
        finalBillAmount: '',
        finalBillDescription: 'Inpatient Room & Discharge Charges',
        finalBillDueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      });
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Discharge failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-base font-semibold text-slate-900">Discharge Management</h2>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          {active.length} Active inpatients ready for discharge · {discharged.length} Discharged summaries
        </p>
      </div>

      {selectedAdmId && (
        <form onSubmit={submitDischarge} className="bg-white border border-sky-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900">
              Complete Discharge Summary — Admission #{selectedAdmId}
            </h3>
            <button type="button" onClick={() => setSelectedAdmId(null)} className="text-xs text-slate-500 hover:text-slate-900">Cancel</button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs text-slate-600 mb-1">Discharge Date</label>
              <input type="date" required value={form.dischargedAt} onChange={(e) => setForm({ ...form, dischargedAt: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums" />
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Condition at Discharge</label>
              <select value={form.dischargeCondition} onChange={(e) => setForm({ ...form, dischargeCondition: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                <option value="Recovered">Recovered</option>
                <option value="Improved">Improved</option>
                <option value="Stable">Stable</option>
                <option value="Referred">Referred</option>
                <option value="Against Medical Advice">Against Medical Advice</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Attending Doctor</label>
              <select value={form.attendingDoctorId} onChange={(e) => setForm({ ...form, attendingDoctorId: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white">
                <option value="">Select Doctor (Optional)</option>
                {doctors.map((d) => <option key={d.id} value={String(d.id)}>{d.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-600 mb-1">Follow-up Date (Optional)</label>
              <input type="date" value={form.followUpDate} onChange={(e) => setForm({ ...form, followUpDate: e.target.value })} className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums" />
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">Discharge Instructions / Summary Notes</label>
            <textarea rows={3} value={form.dischargeNotes} onChange={(e) => setForm({ ...form, dischargeNotes: e.target.value })} placeholder="Post-discharge care instructions, rest guidance, follow-up schedule…" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>

          {patientPendingBills.length > 0 && (
            <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
              <strong>Pending Bill Notice:</strong> This patient already has {patientPendingBills.length} unpaid bill(s) totaling{' '}
              <strong className="tabular-nums">
                {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(
                  patientPendingBills.reduce((s, b) => s + b.total_amount, 0)
                )}
              </strong>{' '}
              ({patientPendingBills.map((b) => b.bill_number).join(', ')}). Ensure settlement or grant grace time before leaving.
            </div>
          )}

          <div className="p-4 rounded-lg bg-blue-50 border border-blue-200 space-y-3">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-blue-950 cursor-pointer">
              <input
                type="checkbox"
                checked={form.createFinalBill}
                onChange={(e) => setForm({ ...form, createFinalBill: e.target.checked })}
              />
              Assign Final Bill Before Patient Leaves Hospital
            </label>
            {form.createFinalBill && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-blue-900 mb-1">Final Bill Description</label>
                  <input
                    value={form.finalBillDescription}
                    onChange={(e) => setForm({ ...form, finalBillDescription: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-blue-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-blue-900 mb-1">Amount (INR)</label>
                  <input
                    type="number"
                    min={0}
                    placeholder="e.g. 5000"
                    value={form.finalBillAmount}
                    onChange={(e) => setForm({ ...form, finalBillAmount: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-blue-200 rounded-md bg-white tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-blue-900 mb-1">Payment Due Date</label>
                  <input
                    type="date"
                    value={form.finalBillDueDate}
                    onChange={(e) => setForm({ ...form, finalBillDueDate: e.target.value })}
                    className="w-full px-3 py-1.5 text-xs border border-blue-200 rounded-md bg-white tabular-nums"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <button type="submit" className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              Confirm Discharge & Free Room
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">Active Inpatients</h3>
        </div>
        {active.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No active inpatients awaiting discharge.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Admission</th>
                  <th className="px-5 py-3 font-medium">Patient</th>
                  <th className="px-5 py-3 font-medium">Room</th>
                  <th className="px-5 py-3 font-medium">Admitted On</th>
                  <th className="px-5 py-3 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {active.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 tabular-nums text-slate-500">#{a.id}</td>
                    <td className="px-5 py-3 font-medium text-slate-900">{a.patient_name}</td>
                    <td className="px-5 py-3 text-slate-700">{a.room_number} ({a.room_type})</td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">{a.admitted_at}</td>
                    <td className="px-5 py-3 text-right">
                      <button type="button" onClick={() => setSelectedAdmId(a.id)} className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md">
                        Prepare Discharge
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h3 className="font-display text-sm font-semibold text-slate-900">Discharged History</h3>
        </div>
        {discharged.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No discharge summaries recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-medium">Patient</th>
                  <th className="px-5 py-3 font-medium">Room</th>
                  <th className="px-5 py-3 font-medium">Stay Dates</th>
                  <th className="px-5 py-3 font-medium">Condition</th>
                  <th className="px-5 py-3 font-medium text-right">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {discharged.map((a) => (
                  <tr key={a.id}>
                    <td className="px-5 py-3 font-medium text-slate-900">{a.patient_name}</td>
                    <td className="px-5 py-3 text-slate-600">{a.room_number}</td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">{a.admitted_at} → {a.discharged_at}</td>
                    <td className="px-5 py-3 font-medium text-slate-800">{a.discharge_condition || 'Recovered'}</td>
                    <td className="px-5 py-3 text-right">
                      <button type="button" onClick={() => setPrintAdm(a)} className="text-xs font-medium text-sky-700 hover:underline inline-flex items-center gap-1">
                        <Printer className="w-3.5 h-3.5" aria-hidden="true" />
                        Print
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {printAdm && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white rounded-lg max-w-lg w-full p-6 space-y-4 shadow-xl">
            <div className="border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">{hospitalName} — Discharge Summary</h3>
              <p className="text-xs text-slate-500">Admission #{printAdm.id}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-sm">
              <div><span className="text-xs text-slate-500 block">Patient</span><strong>{printAdm.patient_name}</strong></div>
              <div><span className="text-xs text-slate-500 block">Room</span><strong>{printAdm.room_number} ({printAdm.room_type})</strong></div>
              <div><span className="text-xs text-slate-500 block">Admitted</span><strong className="tabular-nums">{printAdm.admitted_at}</strong></div>
              <div><span className="text-xs text-slate-500 block">Discharged</span><strong className="tabular-nums">{printAdm.discharged_at}</strong></div>
              <div><span className="text-xs text-slate-500 block">Condition</span><strong>{printAdm.discharge_condition || 'Recovered'}</strong></div>
              <div><span className="text-xs text-slate-500 block">Follow-up</span><strong className="tabular-nums">{printAdm.follow_up_date || 'As advised'}</strong></div>
            </div>
            {printAdm.discharge_notes && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded text-sm text-slate-700">
                <p className="text-xs font-medium text-slate-500 mb-1">Instructions & Notes</p>
                {printAdm.discharge_notes}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setPrintAdm(null)} className="px-3.5 py-1.5 text-xs font-medium border border-slate-300 rounded-md">Close</button>
              <button type="button" onClick={() => window.print()} className="px-3.5 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md">Print Summary</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 4. FEEDBACK & REVIEWS
// =========================================================================
export function FeedbackManagementSection({
  feedback,
  flash,
  reload,
}: { feedback: FeedbackRow[] } & SectionCommon) {
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});

  const updateFeedback = async (id: number, body: { status?: FeedbackStatus; adminReply?: string }) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/feedback/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const remove = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/feedback/${id}`, { method: 'DELETE' });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const avg = feedback.length > 0 ? (feedback.reduce((a, b) => a + b.rating, 0) / feedback.length).toFixed(1) : '0.0';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-base font-semibold text-slate-900">Feedback & Patient Reviews</h2>
        <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
          Average Rating: {avg} / 5 · {feedback.length} Total Reviews
        </p>
      </div>
      {feedback.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
          No patient reviews yet. Patients can submit star ratings and feedback from the Patient Portal or /support.
        </div>
      ) : (
        <div className="space-y-4">
          {feedback.map((f) => (
            <div key={f.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-slate-900">{f.reviewer_name}</span>
                    <span className="inline-flex items-center gap-0.5 text-amber-500 text-xs font-semibold tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-amber-400" aria-hidden="true" />
                      {f.rating}/5
                    </span>
                    <span className="text-xs text-slate-500">{f.category}</span>
                  </div>
                  <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                    {f.doctor_name ? `${f.doctor_name} · ` : ''}{f.created_at}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select aria-label={`Visibility for review ${f.id}`} value={f.status} onChange={(e) => void updateFeedback(f.id, { status: e.target.value as FeedbackStatus })} className="px-2 py-1 text-xs border border-slate-300 rounded bg-white">
                    <option value="Published">Published</option>
                    <option value="Hidden">Hidden</option>
                  </select>
                  <button type="button" onClick={() => void remove(f.id)} aria-label={`Delete review ${f.id}`} className="text-red-700 hover:text-red-900 p-1">
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-slate-700">{f.comment}</p>
              <div className="flex gap-2">
                <input
                  placeholder="Write an official hospital reply…"
                  value={replyDrafts[f.id] ?? f.admin_reply}
                  onChange={(e) => setReplyDrafts({ ...replyDrafts, [f.id]: e.target.value })}
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => void updateFeedback(f.id, { adminReply: replyDrafts[f.id] ?? f.admin_reply })}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Save Reply
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// =========================================================================
// 5. HELPDESK & SUPPORT
// =========================================================================
export function HelpdeskManagementSection({
  tickets,
  flash,
  reload,
}: { tickets: SupportTicketRow[] } & SectionCommon) {
  const [filter, setFilter] = useState('all');
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  const updateTicket = async (id: number, body: { status?: TicketStatus; adminResponse?: string }) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/tickets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update ticket.');
    }
  };

  const removeTicket = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/tickets/${id}`, { method: 'DELETE' });
      flash('ok', res.message);
      await reload();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to delete ticket.');
    }
  };

  const visible = tickets.filter((t) => filter === 'all' || t.status === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">Helpdesk & Support Tickets</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {tickets.filter((t) => t.status === 'Open').length} Open ·{' '}
            {tickets.filter((t) => t.status === 'In Progress').length} In Progress ·{' '}
            {tickets.filter((t) => t.status === 'Resolved').length} Resolved
          </p>
        </div>
        <select aria-label="Filter tickets" value={filter} onChange={(e) => setFilter(e.target.value)} className="px-2.5 py-2 text-xs border border-slate-300 rounded-md bg-white">
          <option value="all">All Tickets</option>
          <option value="Open">Open</option>
          <option value="In Progress">In Progress</option>
          <option value="Resolved">Resolved</option>
          <option value="Closed">Closed</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-6 text-sm text-slate-500">
          No support tickets in this view. Patients and visitors can submit requests from the Helpdesk & Support page.
        </div>
      ) : (
        <div className="space-y-4">
          {visible.map((t) => (
            <div key={t.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-slate-900">
                    #{t.id} · {t.subject}
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {t.contact_name} ({t.contact_email}) · {t.category} · Priority: {t.priority} · {t.created_at}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label={`Status for ticket ${t.id}`}
                    value={t.status}
                    onChange={(e) => void updateTicket(t.id, { status: e.target.value as TicketStatus })}
                    className={`px-2.5 py-1 text-xs font-semibold border rounded-md cursor-pointer ${ticketStatusClass(t.status)}`}
                  >
                    <option value="Open" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Open</option>
                    <option value="In Progress" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">In Progress</option>
                    <option value="Resolved" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Resolved</option>
                    <option value="Closed" className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">Closed</option>
                  </select>
                  <button type="button" onClick={() => void removeTicket(t.id)} aria-label={`Delete ticket ${t.id}`} className="text-red-700 dark:text-red-400 hover:text-red-900 dark:hover:text-red-300 p-1 cursor-pointer">
                    <Trash2 className="w-4 h-4" aria-hidden="true" />
                  </button>
                </div>
              </div>
              <p className="text-sm text-slate-700">{t.description}</p>
              <div className="flex gap-2">
                <input
                  placeholder="Write response to patient/visitor…"
                  value={drafts[t.id] ?? t.admin_response}
                  onChange={(e) => setDrafts({ ...drafts, [t.id]: e.target.value })}
                  className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                />
                <button
                  type="button"
                  onClick={() => void updateTicket(t.id, { adminResponse: drafts[t.id] ?? t.admin_response })}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Send Reply
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
