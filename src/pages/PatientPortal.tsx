import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LogOut, Star } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AdmissionRow,
  AppointmentRow,
  AuthUser,
  BillRow,
  Doctor,
  FeedbackRow,
  HospitalSettings,
  QueueTokenRow,
  SupportTicketRow,
  TicketPriority,
} from '../lib/types';
import { formatINR } from '../shared/healthcareRules';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { PrintableBillModal } from '../components/PrintableBillModal';
import { BillPaymentModal } from '../components/BillPaymentModal';
import { ThemeToggle } from '../lib/theme';

type PatientTab =
  | 'overview'
  | 'book'
  | 'appointments'
  | 'queue'
  | 'admissions'
  | 'billing'
  | 'feedback'
  | 'support'
  | 'assistant'
  | 'notifications'
  | 'profile';

interface PatientPortalProps {
  user: AuthUser;
  settings: HospitalSettings;
  doctors: Doctor[];
  initialDoctorId?: number | null;
  externalTab?: string | null;
  refreshTick?: number;
  onClearExternalTab?: () => void;
  simulatedVerificationToken?: string | null;
  onClearSimulatedToken: () => void;
  onLogout: () => void;
  onUserUpdated: () => void;
}

const NAV_ITEMS: Array<{ id: PatientTab; label: string }> = [
  { id: 'overview', label: 'Dashboard' },
  { id: 'book', label: 'Book Appointment' },
  { id: 'appointments', label: 'My Appointments' },
  { id: 'queue', label: 'Live Queue' },
  { id: 'admissions', label: 'Room & Admissions' },
  { id: 'billing', label: 'Billing' },
  { id: 'feedback', label: 'Feedback & Reviews' },
  { id: 'support', label: 'Helpdesk & Support' },
  { id: 'assistant', label: 'AI Assistant' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'profile', label: 'My Profile' },
];

export function PatientPortal({
  user,
  settings,
  doctors,
  initialDoctorId,
  externalTab,
  refreshTick,
  onClearExternalTab,
  simulatedVerificationToken,
  onClearSimulatedToken,
  onLogout,
  onUserUpdated,
}: PatientPortalProps) {
  const [tab, setTab] = useState<PatientTab>(initialDoctorId ? 'book' : 'overview');
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [selectedBillForPay, setSelectedBillForPay] = useState<BillRow | null>(null);

  // Dashboard state
  const [dashboard, setDashboard] = useState<{
    profile: Record<string, unknown> | null;
    upcomingAppointments: AppointmentRow[];
    activeAdmission: AdmissionRow | null;
    assignedDoctor?: Doctor | null;
    pendingBillsCount: number;
    pendingBillsTotal: number;
    overdueBillsCount?: number;
    activeSubscription: { plan_code: string; plan_name: string; monthly_price: number; expires_at: string | null } | null;
  }>({
    profile: null,
    upcomingAppointments: [],
    activeAdmission: null,
    assignedDoctor: null,
    pendingBillsCount: 0,
    pendingBillsTotal: 0,
    overdueBillsCount: 0,
    activeSubscription: null,
  });

  // Lists
  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionRow[]>([]);
  const [bills, setBills] = useState<BillRow[]>([]);
  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [printBill, setPrintBill] = useState<BillRow | null>(null);

  // Queue, Feedback, Support state
  const [queueInfo, setQueueInfo] = useState<{
    queueDate: string;
    waitingCount: number;
    nowServing: Array<{ token_number: string; department: string }>;
    myTokens: QueueTokenRow[];
  }>({ queueDate: '', waitingCount: 0, nowServing: [], myTokens: [] });
  const [myFeedback, setMyFeedback] = useState<FeedbackRow[]>([]);
  const [fbRating, setFbRating] = useState(5);
  const [fbCategory, setFbCategory] = useState('Overall');
  const [fbDoctorId, setFbDoctorId] = useState('');
  const [fbComment, setFbComment] = useState('');
  const [fbAnon, setFbAnon] = useState(false);

  const [myTickets, setMyTickets] = useState<SupportTicketRow[]>([]);
  const [tkSubject, setTkSubject] = useState('');
  const [tkCategory, setTkCategory] = useState('General');
  const [tkPriority, setTkPriority] = useState<TicketPriority>('Medium');
  const [tkDescription, setTkDescription] = useState('');

  // Booking form
  const [bookDoctorId, setBookDoctorId] = useState<number>(initialDoctorId || doctors[0]?.id || 0);
  const [bookDate, setBookDate] = useState<string>(() => {
    const tomorrow = new Date(Date.now() + 86400 * 1000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [slots, setSlots] = useState<Array<{ time: string; available: boolean }>>([]);
  const [daySupported, setDaySupported] = useState(true);
  const [selectedTime, setSelectedTime] = useState('');
  const [bookReason, setBookReason] = useState('');

  // Reschedule modal state
  const [rescheduleId, setRescheduleId] = useState<number | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('10:00');

  // Verify email token input
  const [verifyTokenInput, setVerifyTokenInput] = useState(simulatedVerificationToken || '');

  // Profile form
  const [pName, setPName] = useState(user.fullName);
  const [pMobile, setPMobile] = useState('');
  const [pDob, setPDob] = useState('');
  const [pGender, setPGender] = useState('');
  const [pAddress, setPAddress] = useState('');
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const showNotice = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
  };

  const loadAll = useCallback(async () => {
    try {
      const [dash, appts, adms, billsRes, notifsRes, qRes, fbRes, tkRes] =
        await Promise.all([
          apiRequest<typeof dashboard>('/api/patient/dashboard'),
          apiRequest<{ appointments: AppointmentRow[] }>('/api/patient/appointments'),
          apiRequest<{ admissions: AdmissionRow[] }>('/api/patient/admissions'),
          apiRequest<{ bills: BillRow[] }>('/api/patient/bills'),
          apiRequest<{ notifications: Array<Record<string, unknown>> }>('/api/patient/notifications'),
          apiRequest<typeof queueInfo>('/api/patient/queue'),
          apiRequest<{ feedback: FeedbackRow[] }>('/api/patient/feedback'),
          apiRequest<{ tickets: SupportTicketRow[] }>('/api/patient/tickets'),
        ]);
      setDashboard(dash);
      setAppointments(appts.appointments);
      setAdmissions(adms.admissions);
      setBills(billsRes.bills);
      setNotifications(notifsRes.notifications);
      setQueueInfo(qRes);
      setMyFeedback(fbRes.feedback);
      setMyTickets(tkRes.tickets);

      if (dash.profile) {
        setPName(String(dash.profile.full_name || ''));
        setPMobile(String(dash.profile.mobile || ''));
        setPDob(String(dash.profile.date_of_birth || ''));
        setPGender(String(dash.profile.gender || ''));
        setPAddress(String(dash.profile.address || ''));
      }
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to load portal data.');
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll, refreshTick]);

  useEffect(() => {
    if (!externalTab) return;
    const validTabs: PatientTab[] = [
      'overview', 'book', 'appointments', 'queue', 'admissions', 'billing',
      'feedback', 'support', 'assistant', 'notifications', 'profile',
    ];
    if (validTabs.includes(externalTab as PatientTab)) {
      setTab(externalTab as PatientTab);
    }
    onClearExternalTab?.();
  }, [externalTab, onClearExternalTab]);

  useEffect(() => {
    if (simulatedVerificationToken) {
      setVerifyTokenInput(simulatedVerificationToken);
    }
  }, [simulatedVerificationToken]);

  useEffect(() => {
    if (!bookDoctorId && doctors[0]?.id) {
      setBookDoctorId(doctors[0].id);
    }
  }, [doctors, bookDoctorId]);

  useEffect(() => {
    if (!bookDoctorId || !bookDate) return;
    setSelectedTime('');
    apiRequest<{ daySupported: boolean; slots: Array<{ time: string; available: boolean }> }>(
      `/api/public/doctors/${bookDoctorId}/slots?date=${encodeURIComponent(bookDate)}`
    )
      .then((res) => {
        setDaySupported(res.daySupported);
        setSlots(res.slots);
      })
      .catch(() => {
        setDaySupported(false);
        setSlots([]);
      });
  }, [bookDoctorId, bookDate]);

  const handleBook = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedTime) {
      showNotice('err', 'Please select an available time slot.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/appointments', {
        method: 'POST',
        body: JSON.stringify({
          doctorId: bookDoctorId,
          date: bookDate,
          time: selectedTime,
          reason: bookReason,
        }),
      });
      showNotice('ok', res.message);
      setBookReason('');
      setSelectedTime('');
      await loadAll();
      // Refresh slot availability
      const updated = await apiRequest<{ daySupported: boolean; slots: Array<{ time: string; available: boolean }> }>(
        `/api/public/doctors/${bookDoctorId}/slots?date=${encodeURIComponent(bookDate)}`
      );
      setSlots(updated.slots);
      setTab('appointments');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Booking failed.');
    }
  };

  const handleCancelAppointment = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/patient/appointments/${id}/cancel`, {
        method: 'POST',
      });
      showNotice('ok', res.message);
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to cancel.');
    }
  };

  const handleRescheduleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rescheduleId) return;
    try {
      const res = await apiRequest<{ message: string }>(
        `/api/patient/appointments/${rescheduleId}/reschedule`,
        {
          method: 'POST',
          body: JSON.stringify({ date: rescheduleDate, time: rescheduleTime }),
        }
      );
      showNotice('ok', res.message);
      setRescheduleId(null);
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Reschedule failed.');
    }
  };

  const handleVerifyEmail = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/patient/verify-email', {
        method: 'POST',
        body: JSON.stringify({ token: verifyTokenInput }),
      });
      showNotice('ok', res.message);
      onClearSimulatedToken();
      onUserUpdated();
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleRequestVerifyToken = async () => {
    try {
      const res = await apiRequest<{ message: string; simulatedVerificationToken?: string }>(
        '/api/auth/patient/request-verify',
        { method: 'POST' }
      );
      showNotice('ok', res.message);
      if (res.simulatedVerificationToken) {
        setVerifyTokenInput(res.simulatedVerificationToken);
      }
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to request token.');
    }
  };

  const handlePayBill = async (
    billId: number,
    payload: { method: 'cash' | 'upi'; upiId?: string; referenceId?: string }
  ) => {
    const res = await apiRequest<{ message: string }>(`/api/patient/bills/${billId}/pay`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    showNotice('ok', res.message);
    await loadAll();
  };

  const handleVerifyHistory = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/verify-history', {
        method: 'POST',
      });
      showNotice('ok', res.message);
      await loadAll();
      onUserUpdated();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to verify previous details.');
    }
  };

  const handleToggleEmailNotifications = async (enabled: boolean) => {
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/notification-preferences', {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      });
      showNotice('ok', res.message);
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Could not update email preferences.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/profile', {
        method: 'PUT',
        body: JSON.stringify({
          fullName: pName,
          mobile: pMobile,
          dateOfBirth: pDob || null,
          gender: pGender || null,
          address: pAddress,
        }),
      });
      showNotice('ok', res.message);
      onUserUpdated();
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      showNotice('err', 'Please select a PNG, JPEG, or WebP image.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      showNotice('err', 'Image size must be under 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/api/uploads/avatar', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: String(reader.result) }),
        });
        showNotice('ok', 'Profile picture updated.');
        onUserUpdated();
        await loadAll();
      } catch (err) {
        showNotice('err', err instanceof Error ? err.message : 'Upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPassword, newPassword }),
      });
      showNotice('ok', res.message);
      setCurPassword('');
      setNewPassword('');
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Password update failed.');
    }
  };

  const handleSubmitFeedback = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/feedback', {
        method: 'POST',
        body: JSON.stringify({
          category: fbCategory,
          rating: fbRating,
          comment: fbComment,
          doctorId: fbDoctorId ? Number(fbDoctorId) : null,
          anonymous: fbAnon,
        }),
      });
      showNotice('ok', res.message);
      setFbComment('');
      setFbRating(5);
      setFbAnon(false);
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to submit feedback.');
    }
  };

  const handleSubmitTicket = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/patient/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: tkSubject,
          category: tkCategory,
          priority: tkPriority,
          description: tkDescription,
        }),
      });
      showNotice('ok', res.message);
      setTkSubject('');
      setTkDescription('');
      await loadAll();
    } catch (err) {
      showNotice('err', err instanceof Error ? err.message : 'Unable to submit support ticket.');
    }
  };

  const currentDoctor = doctors.find((d) => d.id === bookDoctorId);

  const approvalStatus = String(dashboard.profile?.approval_status || user.approvalStatus || 'Pending');
  const detailsVerified = Number(dashboard.profile?.details_verified || (user.detailsVerified ? 1 : 0)) === 1;
  const emailNotifEnabled = dashboard.profile?.email_notifications_enabled === undefined
    ? true
    : Number(dashboard.profile.email_notifications_enabled) === 1;
  const todayIso = new Date().toISOString().slice(0, 10);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors">
      {/* Blue Left Sidebar */}
      <aside className="w-full lg:w-64 bg-blue-800 dark:bg-blue-950 text-white border-b lg:border-b-0 lg:border-r border-blue-900 flex flex-col no-print">
        <div className="px-5 py-5 border-b border-blue-700/70">
          <p className="font-display text-base font-bold text-white truncate">
            {settings.hospitalName}
          </p>
          <p className="text-xs text-blue-100 mt-0.5 truncate">Patient Portal · {user.fullName}</p>
        </div>
        <nav aria-label="Patient sections" className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setToast(null);
                setTab(item.id);
              }}
              className={`text-left px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                tab === item.id
                  ? 'bg-white/20 text-white font-semibold'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="mt-auto p-3 border-t border-blue-700/70 hidden lg:block">
          <button
            type="button"
            onClick={onLogout}
            className="w-full px-3 py-2 text-sm text-blue-100 hover:text-white hover:bg-white/10 rounded-md inline-flex items-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-6 h-16 flex items-center justify-between gap-4 no-print">
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white truncate">
            {NAV_ITEMS.find((i) => i.id === tab)?.label}
          </h1>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">{user.email}</span>
            <ThemeToggle />
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-5xl w-full mx-auto space-y-6">
          {toast && (
            <div
              role="status"
              className={`p-3.5 rounded-md text-sm border ${
                toast.type === 'ok'
                  ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100'
                  : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              }`}
            >
              {toast.text}
            </div>
          )}

          {!user.emailVerified && (
            <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-amber-900">
                    Email verification pending
                  </p>
                  <p className="text-xs text-amber-800 mt-0.5">
                    {settings.smtpConfigured
                      ? 'Check your registered email inbox for the verification token.'
                      : 'SMTP is not configured (Demo Mode). Enter the simulated verification token logged below.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRequestVerifyToken()}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-amber-300 text-amber-900 rounded-md hover:bg-amber-100"
                >
                  Generate New Token
                </button>
              </div>
              <form onSubmit={handleVerifyEmail} className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="verify-token-input" className="sr-only">
                  Verification token
                </label>
                <input
                  id="verify-token-input"
                  type="text"
                  value={verifyTokenInput}
                  onChange={(e) => setVerifyTokenInput(e.target.value)}
                  placeholder="Paste verification token"
                  className="flex-1 px-3 py-1.5 text-xs font-mono bg-white border border-amber-300 rounded-md"
                />
                <button
                  type="submit"
                  className="px-4 py-1.5 text-xs font-medium bg-amber-900 text-white rounded-md hover:bg-amber-800 whitespace-nowrap"
                >
                  Verify Email
                </button>
              </form>
            </div>
          )}

          {tab === 'overview' && (
            <div className="space-y-6">
              {/* Approval Status & Assigned Doctor */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className={`rounded-lg p-4 border text-sm ${
                  approvalStatus === 'Confirmed'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
                }`}>
                  <p className="font-semibold">
                    Account Status: {approvalStatus === 'Confirmed' ? 'Confirmed by Admin' : 'Pending Admin Approval'}
                  </p>
                  <p className="text-xs mt-1 opacity-90">
                    {approvalStatus === 'Confirmed'
                      ? `Your personal email (${user.email}) is confirmed and receives regular hospital updates.`
                      : `You are listed in the hospital Pending queue while the administrator reviews your account. You can still book appointments and use the portal.`}
                  </p>
                </div>

                {dashboard.assignedDoctor && (
                  <div className="rounded-lg p-4 border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-sm text-blue-950 dark:text-blue-100">
                    <p className="font-semibold">
                      Assigned Doctor: {dashboard.assignedDoctor.full_name} ({dashboard.assignedDoctor.specialization})
                    </p>
                    {dashboard.assignedDoctor.is_in_operation === 1 ? (
                      <p className="text-xs mt-1 text-rose-700 dark:text-rose-300 font-medium">
                        Currently in Operation{dashboard.assignedDoctor.operation_room ? ` (${dashboard.assignedDoctor.operation_room})` : ''}
                        {dashboard.assignedDoctor.operation_details ? ` — ${dashboard.assignedDoctor.operation_details}` : ''}
                        {dashboard.assignedDoctor.operation_expected_end ? ` · Expected Return: ${dashboard.assignedDoctor.operation_expected_end}` : ''}
                      </p>
                    ) : (
                      <p className="text-xs mt-1 opacity-85">
                        Status: {dashboard.assignedDoctor.availability_status} · Hours: {dashboard.assignedDoctor.start_time}–{dashboard.assignedDoctor.end_time}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {/* Billing caution banner if pending or overdue bills */}
              {dashboard.pendingBillsCount > 0 && (
                <div className={`rounded-lg p-4 border flex flex-wrap items-center justify-between gap-3 ${
                  (dashboard.overdueBillsCount || 0) > 0
                    ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-900 dark:text-red-100'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-100'
                }`}>
                  <div className="text-sm">
                    <p className="font-semibold">
                      {(dashboard.overdueBillsCount || 0) > 0
                        ? `Billing Caution: ${dashboard.overdueBillsCount} overdue bill(s) require attention`
                        : `Payment Reminder: ${dashboard.pendingBillsCount} pending bill(s) totaling ${formatINR(dashboard.pendingBillsTotal)}`}
                    </p>
                    <p className="text-xs mt-0.5 opacity-90">
                      Please pay on time via Cash or UPI. If you need extra time, contact the administrator for a grace period extension.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('billing')}
                    className="px-3.5 py-1.5 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                  >
                    Open Billing & Pay
                  </button>
                </div>
              )}

              {/* Returning patient verification card */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Returning Patient Check — Verify Previous Details & Bills
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                    {detailsVerified
                      ? `Verified on ${String(dashboard.profile?.last_verified_at || 'your last check')}. You currently have ${appointments.length} appointment(s), ${admissions.length} admission(s), and ${bills.length} bill(s) on file.`
                      : `Please review your previous appointments (${appointments.length}), admissions (${admissions.length}), and bills (${bills.length}) and confirm your details are accurate.`}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleVerifyHistory()}
                  className="px-4 py-2 text-xs font-medium rounded-md bg-blue-700 text-white hover:bg-blue-800 cursor-pointer whitespace-nowrap"
                >
                  {detailsVerified ? 'Re-verify Details & Bills' : 'Verify Previous Details & Bills'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Upcoming Appointments</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {dashboard.upcomingAppointments.length}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Active Room</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {dashboard.activeAdmission ? dashboard.activeAdmission.room_number : 'None'}
                  </p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pending Bills</p>
                  <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
                    {formatINR(dashboard.pendingBillsTotal)}
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Upcoming Appointments
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('book')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                  >
                    Book Appointment
                  </button>
                </div>
                {dashboard.upcomingAppointments.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    You have no upcoming appointments. Book a consultation with an available doctor to get started.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">Doctor</th>
                          <th className="px-6 py-3 font-medium">Date</th>
                          <th className="px-6 py-3 font-medium">Time</th>
                          <th className="px-6 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dashboard.upcomingAppointments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-6 py-3 font-medium text-slate-900">
                              {a.doctor_name} · <span className="font-normal text-slate-500">{a.specialization}</span>
                            </td>
                            <td className="px-6 py-3 tabular-nums text-slate-700">{a.appointment_date}</td>
                            <td className="px-6 py-3 tabular-nums text-slate-700">{a.appointment_time}</td>
                            <td className="px-6 py-3 font-medium text-slate-800">{a.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'book' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-2xl">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Book a Doctor Appointment
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Booked slots are disabled automatically to prevent double booking.
              </p>

              <form onSubmit={handleBook} className="mt-6 space-y-5">
                <div>
                  <label htmlFor="book-doctor" className="block text-sm font-medium text-slate-700 mb-1">
                    Select doctor
                  </label>
                  <select
                    id="book-doctor"
                    value={bookDoctorId}
                    onChange={(e) => setBookDoctorId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} — {d.specialization} ({formatINR(d.consultation_fee)}) ·{' '}
                        {d.availability_status || 'Active'}
                      </option>
                    ))}
                  </select>
                  {currentDoctor && (
                    <div className="mt-1.5 space-y-1">
                      <p className="text-xs text-slate-500 tabular-nums">
                        Available: {currentDoctor.available_days} · {currentDoctor.start_time}–
                        {currentDoctor.end_time} · Status:{' '}
                        <span
                          className={
                            currentDoctor.availability_status === 'Busy'
                              ? 'font-semibold text-amber-700'
                              : currentDoctor.availability_status === 'Not Attended'
                                ? 'font-semibold text-red-700'
                                : 'font-semibold text-emerald-700'
                          }
                        >
                          {currentDoctor.availability_status || 'Active'}
                        </span>
                      </p>
                      {currentDoctor.is_in_operation === 1 && (
                        <div className="text-xs text-rose-900 dark:text-rose-100 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-md p-2.5 space-y-0.5">
                          <p className="font-semibold">
                            Doctor is currently in Operation{currentDoctor.operation_room ? ` (${currentDoctor.operation_room})` : ''}
                          </p>
                          {currentDoctor.operation_details && <p>{currentDoctor.operation_details}</p>}
                          {(currentDoctor.operation_start_time || currentDoctor.operation_expected_end) && (
                            <p className="tabular-nums">
                              {currentDoctor.operation_start_time ? `Started: ${currentDoctor.operation_start_time}` : ''}
                              {currentDoctor.operation_start_time && currentDoctor.operation_expected_end ? ' · ' : ''}
                              {currentDoctor.operation_expected_end ? `Expected End: ${currentDoctor.operation_expected_end}` : ''}
                            </p>
                          )}
                        </div>
                      )}
                      {currentDoctor.availability_status === 'Not Attended' && (
                        <p className="text-xs text-red-800 bg-red-50 border border-red-200 rounded-md p-2.5">
                          This doctor is currently marked as Not Attended and cannot accept bookings. Please choose another doctor.
                        </p>
                      )}
                      {currentDoctor.availability_status === 'Busy' && !currentDoctor.is_in_operation && (
                        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-2.5">
                          This doctor is currently Busy. You can still submit a slot request and the hospital will confirm availability.
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="book-date" className="block text-sm font-medium text-slate-700 mb-1">
                    Appointment date
                  </label>
                  <input
                    id="book-date"
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={bookDate}
                    onChange={(e) => setBookDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <div>
                  <p className="block text-sm font-medium text-slate-700 mb-2">Available time slots</p>
                  {!daySupported ? (
                    <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md p-3">
                      This doctor is not scheduled on the selected day. Please choose one of: {currentDoctor?.available_days}.
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {slots.map((slot) => (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.available}
                          onClick={() => setSelectedTime(slot.time)}
                          className={`py-2 text-xs font-medium rounded-md border tabular-nums transition-colors ${
                            !slot.available
                              ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed line-through'
                              : selectedTime === slot.time
                                ? 'bg-sky-600 text-white border-sky-600'
                                : 'bg-white text-slate-700 border-slate-300 hover:border-sky-600'
                          }`}
                        >
                          {slot.time}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="book-reason" className="block text-sm font-medium text-slate-700 mb-1">
                    Reason for visit (optional)
                  </label>
                  <input
                    id="book-reason"
                    type="text"
                    value={bookReason}
                    onChange={(e) => setBookReason(e.target.value)}
                    placeholder="e.g., Routine follow-up consultation"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>

                <button
                  type="submit"
                  disabled={!selectedTime || currentDoctor?.availability_status === 'Not Attended'}
                  className="px-5 py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-50 rounded-md"
                >
                  {currentDoctor?.availability_status === 'Not Attended'
                    ? 'Doctor Not Attended'
                    : currentDoctor?.availability_status === 'Busy'
                      ? 'Request Booking (Doctor Busy)'
                      : 'Confirm Booking Request'}
                </button>
              </form>
            </div>
          )}

          {tab === 'appointments' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Appointment History
                  </h2>
                  <button
                    type="button"
                    onClick={() => setTab('book')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                  >
                    New Appointment
                  </button>
                </div>
                {appointments.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No appointments booked yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">ID</th>
                          <th className="px-6 py-3 font-medium">Doctor</th>
                          <th className="px-6 py-3 font-medium">Date & Time</th>
                          <th className="px-6 py-3 font-medium">Fee</th>
                          <th className="px-6 py-3 font-medium">Status</th>
                          <th className="px-6 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {appointments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-6 py-3 tabular-nums text-slate-500">#{a.id}</td>
                            <td className="px-6 py-3">
                              <p className="font-medium text-slate-900">{a.doctor_name}</p>
                              <p className="text-xs text-slate-500">{a.specialization}</p>
                            </td>
                            <td className="px-6 py-3 tabular-nums text-slate-700">
                              {a.appointment_date} · {a.appointment_time}
                              {a.requested_reschedule_date && (
                                <p className="text-xs text-amber-700">
                                  Requested: {a.requested_reschedule_date} {a.requested_reschedule_time}
                                </p>
                              )}
                            </td>
                            <td className="px-6 py-3 tabular-nums text-slate-700">
                              {formatINR(a.consultation_fee || 0)}
                            </td>
                            <td className="px-6 py-3 font-medium text-slate-800">{a.status}</td>
                            <td className="px-6 py-3 text-right space-x-2 whitespace-nowrap">
                              {a.status !== 'Cancelled' && a.status !== 'Completed' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRescheduleId(a.id);
                                      setRescheduleDate(a.appointment_date);
                                      setRescheduleTime(a.appointment_time);
                                    }}
                                    className="text-xs font-medium text-sky-700 hover:underline"
                                  >
                                    Reschedule
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleCancelAppointment(a.id)}
                                    className="text-xs font-medium text-red-700 hover:underline"
                                  >
                                    Cancel
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {rescheduleId && (
                <form
                  onSubmit={handleRescheduleSubmit}
                  className="bg-white border border-slate-200 rounded-lg p-5 flex flex-wrap items-end gap-4"
                >
                  <div>
                    <label htmlFor="rs-date" className="block text-xs font-medium text-slate-700 mb-1">
                      New date (Appt #{rescheduleId})
                    </label>
                    <input
                      id="rs-date"
                      type="date"
                      required
                      value={rescheduleDate}
                      onChange={(e) => setRescheduleDate(e.target.value)}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="rs-time" className="block text-xs font-medium text-slate-700 mb-1">
                      Preferred time (HH:MM)
                    </label>
                    <input
                      id="rs-time"
                      type="time"
                      required
                      value={rescheduleTime}
                      onChange={(e) => setRescheduleTime(e.target.value)}
                      className="px-3 py-1.5 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-md hover:bg-sky-700"
                  >
                    Submit Request
                  </button>
                  <button
                    type="button"
                    onClick={() => setRescheduleId(null)}
                    className="px-3 py-2 text-xs text-slate-600 hover:text-slate-900"
                  >
                    Dismiss
                  </button>
                </form>
              )}
            </div>
          )}

          {tab === 'admissions' && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  My Room Allocations & Admissions
                </h2>
              </div>
              {admissions.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">
                  You have no inpatient room allocations or admission records on file.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-6 py-3 font-medium">Room</th>
                        <th className="px-6 py-3 font-medium">Type</th>
                        <th className="px-6 py-3 font-medium">Daily Rate</th>
                        <th className="px-6 py-3 font-medium">Admitted</th>
                        <th className="px-6 py-3 font-medium">Discharged</th>
                        <th className="px-6 py-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {admissions.map((adm) => (
                        <tr key={adm.id}>
                          <td className="px-6 py-3 font-medium tabular-nums">Room {adm.room_number}</td>
                          <td className="px-6 py-3 text-slate-700">{adm.room_type}</td>
                          <td className="px-6 py-3 tabular-nums text-slate-700">
                            {formatINR(adm.daily_rate || 0)}/day
                          </td>
                          <td className="px-6 py-3 tabular-nums text-slate-700">{adm.admitted_at}</td>
                          <td className="px-6 py-3 tabular-nums text-slate-700">
                            {adm.discharged_at || '—'}
                          </td>
                          <td className="px-6 py-3 font-medium text-slate-800">{adm.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {tab === 'billing' && (
            <div className="space-y-4">
              <div className="rounded-lg p-4 border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
                <strong>Billing Caution:</strong> Please clear pending bills before the due date using <strong>Cash</strong> or <strong>UPI / QR Scanner</strong>. If you are unable to pay on time, contact the hospital administrator to request a grace period extension. All payment records are saved permanently in the hospital database.
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    My Billing & Invoices (INR)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Pay bills securely via Cash or UPI (including scannable QR code). Every payment reference is recorded for future verification.
                  </p>
                </div>
                {bills.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 dark:text-slate-400">You have no bills issued yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="px-6 py-3 font-medium">Bill #</th>
                          <th className="px-6 py-3 font-medium">Issued / Due</th>
                          <th className="px-6 py-3 font-medium text-right">Total</th>
                          <th className="px-6 py-3 font-medium">Status & Payment</th>
                          <th className="px-6 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {bills.map((b) => {
                          const effDue = b.grace_until || b.due_date;
                          const isOverdue = b.payment_status === 'Pending' && Boolean(effDue && effDue < todayIso);
                          return (
                            <tr key={b.id}>
                              <td className="px-6 py-3 font-mono text-xs text-slate-900 dark:text-white">{b.bill_number}</td>
                              <td className="px-6 py-3 tabular-nums text-xs text-slate-700 dark:text-slate-300">
                                <div>Issued: {b.bill_date}</div>
                                {b.due_date && (
                                  <div className={isOverdue ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-slate-500 dark:text-slate-400'}>
                                    Due: {b.due_date}
                                  </div>
                                )}
                                {b.grace_until && (
                                  <div className="text-blue-700 dark:text-blue-400 font-medium">
                                    Grace until: {b.grace_until}
                                  </div>
                                )}
                              </td>
                              <td className="px-6 py-3 text-right font-semibold tabular-nums text-slate-900 dark:text-white">
                                {formatINR(b.total_amount)}
                              </td>
                              <td className="px-6 py-3 text-xs">
                                <span className={`inline-block px-2.5 py-0.5 font-semibold rounded-md border ${
                                  b.payment_status === 'Paid'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700'
                                    : isOverdue
                                      ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-700'
                                      : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700'
                                }`}>
                                  {isOverdue ? 'Overdue' : b.payment_status}
                                </span>
                                {b.payment_method && (
                                  <div className="text-slate-500 dark:text-slate-400 mt-0.5 uppercase">
                                    {b.payment_method}{b.payment_reference ? ` · ${b.payment_reference}` : ''}
                                  </div>
                                )}
                                {b.paid_at && (
                                  <div className="text-[11px] text-slate-400 tabular-nums">
                                    Paid: {b.paid_at.slice(0, 16)}
                                  </div>
                                )}
                              </td>
                              <td className="px-6 py-3 text-right space-x-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setPrintBill(b)}
                                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  View / Print
                                </button>
                                {b.payment_status === 'Pending' && (
                                  <button
                                    type="button"
                                    onClick={() => setSelectedBillForPay(b)}
                                    className="px-3 py-1.5 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer"
                                  >
                                    Pay (Cash / UPI)
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'queue' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <p className="text-xs text-slate-500">Queue Date</p>
                  <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {queueInfo.queueDate || new Date().toISOString().slice(0, 10)}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <p className="text-xs text-slate-500">Currently Waiting</p>
                  <p className="mt-1 text-2xl font-bold text-sky-700 tabular-nums">
                    {queueInfo.waitingCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <p className="text-xs text-slate-500">Now Serving</p>
                  {queueInfo.nowServing.length === 0 ? (
                    <p className="mt-1 text-sm font-medium text-slate-500">None called yet</p>
                  ) : (
                    <div className="mt-1 flex flex-wrap gap-2">
                      {queueInfo.nowServing.map((s) => (
                        <span
                          key={s.token_number}
                          className="text-sm font-bold text-emerald-700 tabular-nums"
                        >
                          {s.token_number} ({s.department})
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    My Queue Tokens Today
                  </h2>
                  <button
                    type="button"
                    onClick={() => void loadAll()}
                    className="px-3 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded-md hover:bg-sky-100"
                  >
                    Refresh Queue
                  </button>
                </div>
                {queueInfo.myTokens.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No walk-in queue token issued to your account today. Reception issues live tokens at the hospital desk.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {queueInfo.myTokens.map((t) => (
                      <div key={t.id} className="px-6 py-4 flex items-center justify-between gap-4">
                        <div>
                          <p className="text-lg font-bold text-slate-900 tabular-nums">
                            {t.token_number}
                          </p>
                          <p className="text-xs text-slate-500">
                            {t.department}
                            {t.doctor_name ? ` · ${t.doctor_name}` : ''} · {t.priority}
                          </p>
                        </div>
                        <span className="text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded">
                          {t.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'feedback' && (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <form
                onSubmit={handleSubmitFeedback}
                className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
              >
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Share Your Feedback
                </h2>
                <div>
                  <span className="block text-xs font-medium text-slate-700 mb-1.5">Rating</span>
                  <div className="flex items-center gap-1.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFbRating(star)}
                        aria-label={`Rate ${star} star${star > 1 ? 's' : ''}`}
                        className="p-1"
                      >
                        <Star
                          className={`w-6 h-6 transition-colors ${
                            star <= fbRating
                              ? 'text-amber-500 fill-amber-500'
                              : 'text-slate-300'
                          }`}
                          aria-hidden="true"
                        />
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label htmlFor="fb-cat" className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    id="fb-cat"
                    value={fbCategory}
                    onChange={(e) => setFbCategory(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Overall">Overall Experience</option>
                    <option value="Doctor Consultation">Doctor Consultation</option>
                    <option value="Staff & Nursing">Staff & Nursing</option>
                    <option value="Rooms & Cleanliness">Rooms & Cleanliness</option>
                    <option value="Billing & Desk">Billing & Desk</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="fb-doc" className="block text-xs font-medium text-slate-700 mb-1">
                    Doctor (optional)
                  </label>
                  <select
                    id="fb-doc"
                    value={fbDoctorId}
                    onChange={(e) => setFbDoctorId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">General Hospital Review</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.full_name} — {d.specialization}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="fb-comment" className="block text-xs font-medium text-slate-700 mb-1">
                    Your review
                  </label>
                  <textarea
                    id="fb-comment"
                    rows={4}
                    required
                    value={fbComment}
                    onChange={(e) => setFbComment(e.target.value)}
                    placeholder="Share how your visit went..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fbAnon}
                    onChange={(e) => setFbAnon(e.target.checked)}
                    className="rounded border-slate-300 text-sky-600"
                  />
                  Post anonymously as &ldquo;Anonymous Patient&rdquo;
                </label>
                <button
                  type="submit"
                  className="w-full py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Submit Review
                </button>
              </form>

              <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    My Submitted Reviews
                  </h2>
                </div>
                {myFeedback.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">You have not submitted any reviews yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {myFeedback.map((f) => (
                      <div key={f.id} className="p-5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-slate-700">
                            {f.category}
                            {f.doctor_name ? ` · ${f.doctor_name}` : ''}
                          </span>
                          <span className="text-xs font-semibold text-amber-600 tabular-nums">
                            {f.rating} / 5 ★
                          </span>
                        </div>
                        <p className="text-sm text-slate-800">{f.comment}</p>
                        {f.admin_reply && (
                          <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded p-2.5">
                            <span className="font-semibold text-slate-900">Hospital Reply: </span>
                            {f.admin_reply}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'support' && (
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
              <form
                onSubmit={handleSubmitTicket}
                className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
              >
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Open Support Ticket
                </h2>
                <div>
                  <label htmlFor="tk-sub" className="block text-xs font-medium text-slate-700 mb-1">
                    Subject
                  </label>
                  <input
                    id="tk-sub"
                    type="text"
                    required
                    value={tkSubject}
                    onChange={(e) => setTkSubject(e.target.value)}
                    placeholder="Short summary of your issue"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="tk-cat" className="block text-xs font-medium text-slate-700 mb-1">
                      Category
                    </label>
                    <select
                      id="tk-cat"
                      value={tkCategory}
                      onChange={(e) => setTkCategory(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      <option value="General">General</option>
                      <option value="Appointment">Appointment</option>
                      <option value="Billing">Billing</option>
                      <option value="Room & Admission">Room & Admission</option>
                      <option value="Emergency Desk">Emergency Desk</option>
                      <option value="Technical">Technical</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="tk-pri" className="block text-xs font-medium text-slate-700 mb-1">
                      Priority
                    </label>
                    <select
                      id="tk-pri"
                      value={tkPriority}
                      onChange={(e) => setTkPriority(e.target.value as TicketPriority)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Low">Low</option>
                      <option value="Medium">Medium</option>
                      <option value="High">High</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label htmlFor="tk-desc" className="block text-xs font-medium text-slate-700 mb-1">
                    Description
                  </label>
                  <textarea
                    id="tk-desc"
                    rows={4}
                    required
                    value={tkDescription}
                    onChange={(e) => setTkDescription(e.target.value)}
                    placeholder="Provide details so the helpdesk can respond quickly..."
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Submit Ticket
                </button>
              </form>

              <div className="lg:col-span-3 bg-white border border-slate-200 rounded-lg overflow-hidden h-fit">
                <div className="px-6 py-4 border-b border-slate-200">
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    My Helpdesk Tickets
                  </h2>
                </div>
                {myTickets.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No support tickets submitted yet.</p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {myTickets.map((t) => (
                      <div key={t.id} className="p-5 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-semibold text-slate-900">
                            #{t.id} · {t.subject}
                          </p>
                          <span className="text-xs font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-800">
                            {t.status}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {t.category} · Priority: {t.priority} · {t.created_at.slice(0, 10)}
                        </p>
                        <p className="text-sm text-slate-700">{t.description}</p>
                        {t.admin_response && (
                          <div className="text-xs text-sky-900 bg-sky-50 border border-sky-200 rounded p-2.5">
                            <span className="font-semibold">Support Reply: </span>
                            {t.admin_response}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'assistant' && <AiAssistantPanel role="patient" />}

          {tab === 'notifications' && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Notification History
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Notifications are sent strictly to your personal email: <strong className="text-slate-800 dark:text-slate-200">{user.email}</strong>
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={emailNotifEnabled}
                    onChange={(e) => void handleToggleEmailNotifications(e.target.checked)}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Send regular updates to my email
                </label>
              </div>
              {notifications.length === 0 ? (
                <p className="p-6 text-sm text-slate-500">No notifications recorded yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <li key={String(n.id)} className="px-6 py-4 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">{String(n.subject)}</p>
                        <span className="text-xs text-slate-500 tabular-nums">
                          {String(n.delivery_mode)} · {String(n.created_at).slice(0, 16)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600">{String(n.body_preview)}</p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {tab === 'profile' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Personal Details
                </h2>

                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-full overflow-hidden bg-slate-200 border border-slate-300 flex items-center justify-center shrink-0">
                    {user.avatarPath ? (
                      <img
                        src={user.avatarPath}
                        alt={user.fullName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="font-display text-lg font-semibold text-slate-600">
                        {user.fullName.slice(0, 2).toUpperCase()}
                      </span>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="patient-avatar"
                      className="inline-block px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 rounded-md hover:bg-sky-50 cursor-pointer"
                    >
                      Upload Profile Picture
                    </label>
                    <input
                      id="patient-avatar"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => handleAvatarFile(e.target.files?.[0])}
                    />
                    <p className="text-xs text-slate-500 mt-1">PNG, JPEG, or WebP · Max 2 MB</p>
                  </div>
                </div>

                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-500 mb-1">
                      Registered email (read-only)
                    </label>
                    <p className="text-sm text-slate-800">{user.email}</p>
                  </div>
                  <div>
                    <label htmlFor="pp-name" className="block text-xs font-medium text-slate-700 mb-1">
                      Full name
                    </label>
                    <input
                      id="pp-name"
                      type="text"
                      required
                      value={pName}
                      onChange={(e) => setPName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="pp-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                      Mobile number
                    </label>
                    <input
                      id="pp-mobile"
                      type="tel"
                      required
                      value={pMobile}
                      onChange={(e) => setPMobile(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pp-dob" className="block text-xs font-medium text-slate-700 mb-1">
                        Date of birth
                      </label>
                      <input
                        id="pp-dob"
                        type="date"
                        value={pDob}
                        onChange={(e) => setPDob(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label htmlFor="pp-gender" className="block text-xs font-medium text-slate-700 mb-1">
                        Gender
                      </label>
                      <select
                        id="pp-gender"
                        value={pGender}
                        onChange={(e) => setPGender(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">Prefer not to say</option>
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                        <option value="Non-binary">Non-binary</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pp-address" className="block text-xs font-medium text-slate-700 mb-1">
                      Address
                    </label>
                    <input
                      id="pp-address"
                      type="text"
                      value={pAddress}
                      onChange={(e) => setPAddress(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                  >
                    Save Profile
                  </button>
                </form>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-6 h-fit">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Change Password
                </h2>
                <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
                  <div>
                    <label htmlFor="cp-cur" className="block text-xs font-medium text-slate-700 mb-1">
                      Current password
                    </label>
                    <input
                      id="cp-cur"
                      type="password"
                      required
                      value={curPassword}
                      onChange={(e) => setCurPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label htmlFor="cp-new" className="block text-xs font-medium text-slate-700 mb-1">
                      New password
                    </label>
                    <input
                      id="cp-new"
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, lower, number"
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    Update Password
                  </button>
                </form>
              </div>
            </div>
          )}
        </main>
      </div>

      {printBill && (
        <PrintableBillModal
          bill={printBill}
          settings={settings}
          onClose={() => setPrintBill(null)}
        />
      )}

      {selectedBillForPay && (
        <BillPaymentModal
          bill={selectedBillForPay}
          hospitalName={settings.hospitalName}
          hospitalUpiId={settings.upiId || 'royalshospital@upi'}
          mode="patient"
          onClose={() => setSelectedBillForPay(null)}
          onConfirm={(payload) => handlePayBill(selectedBillForPay.id, payload)}
        />
      )}
    </div>
  );
}
