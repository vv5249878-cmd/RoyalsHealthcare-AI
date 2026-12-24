import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, LogOut, Plus } from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../lib/api';
import type {
  AdmissionRow,
  AppointmentRow,
  AuthUser,
  BillRow,
  DatabaseHealth,
  Doctor,
  DoctorAvailabilityStatus,
  ExtendedHospitalAnalytics,
  FeedbackRow,
  HospitalSettings,
  OperationRow,
  OperationStatus,
  QueueTokenRow,
  RoomRow,
  StaffRow,
  SupportTicketRow,
  UploadedReportRow,
} from '../lib/types';
import { formatINR } from '../shared/healthcareRules';
import { HospitalChart } from '../components/HospitalChart';
import { AiAssistantPanel } from '../components/AiAssistantPanel';
import { PrintableBillModal } from '../components/PrintableBillModal';
import { BillPaymentModal } from '../components/BillPaymentModal';
import { ThemeToggle } from '../lib/theme';
import { AdminAnalyticsSection, type AnalyticsFilters } from '../components/AdminAnalyticsSection';
import {
  DischargeManagementSection,
  FeedbackManagementSection,
  HelpdeskManagementSection,
  QueueManagementSection,
  StaffManagementSection,
} from '../components/AdminExtraModules';

type AdminTab =
  | 'dashboard'
  | 'analytics'
  | 'patients'
  | 'doctors'
  | 'appointments'
  | 'queue'
  | 'rooms'
  | 'admissions'
  | 'discharge'
  | 'operations'
  | 'staff'
  | 'billing'
  | 'feedback'
  | 'helpdesk'
  | 'notifications'
  | 'assistant'
  | 'reports'
  | 'settings'
  | 'profile';

interface AdminPortalProps {
  user: AuthUser;
  settings: HospitalSettings;
  externalTab?: string | null;
  refreshTick?: number;
  onClearExternalTab?: () => void;
  onSettingsUpdated: () => void;
  onDoctorsUpdated: () => void;
  onUserUpdated: () => void;
  onLogout: () => void;
}

const ADMIN_NAV: Array<{ id: AdminTab; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'patients', label: 'Patients' },
  { id: 'doctors', label: 'Doctors' },
  { id: 'appointments', label: 'Visits & Appts' },
  { id: 'queue', label: 'Queue Mgmt' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'admissions', label: 'Admissions' },
  { id: 'discharge', label: 'Discharge Mgmt' },
  { id: 'operations', label: 'Operations' },
  { id: 'staff', label: 'Staff Mgmt' },
  { id: 'billing', label: 'Billing' },
  { id: 'feedback', label: 'Feedback & Reviews' },
  { id: 'helpdesk', label: 'Helpdesk & Support' },
  { id: 'notifications', label: 'Email Notifications' },
  { id: 'assistant', label: 'AI Assistant' },
  { id: 'reports', label: 'Reports' },
  { id: 'settings', label: 'Settings' },
  { id: 'profile', label: 'Admin Profile' },
];

export function AdminPortal({
  user,
  settings,
  externalTab,
  refreshTick,
  onClearExternalTab,
  onSettingsUpdated,
  onDoctorsUpdated,
  onUserUpdated,
  onLogout,
}: AdminPortalProps) {
  const [tab, setTab] = useState<AdminTab>('dashboard');
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Data state
  const [stats, setStats] = useState<Record<string, number>>({});
  const [dailyTrend, setDailyTrend] = useState<Array<{ date: string; count: number }>>([]);
  const [recentAppointments, setRecentAppointments] = useState<AppointmentRow[]>([]);
  const [smtpConfigured, setSmtpConfigured] = useState(false);

  const [patients, setPatients] = useState<Array<Record<string, unknown>>>([]);
  const [patientSearch, setPatientSearch] = useState('');
  const [patientApprovalFilter, setPatientApprovalFilter] = useState<'all' | 'Pending' | 'Confirmed'>('all');
  const [broadcastForm, setBroadcastForm] = useState({ target: 'all' as 'all' | 'pending' | 'confirmed', subject: '', message: '' });
  const [selectedPatient, setSelectedPatient] = useState<{
    patient: Record<string, unknown>;
    appointments: AppointmentRow[];
    admissions: AdmissionRow[];
    bills: BillRow[];
  } | null>(null);
  const [editingPatientId, setEditingPatientId] = useState<number | null>(null);
  const [patientEditForm, setPatientEditForm] = useState({
    fullName: '',
    email: '',
    mobile: '',
    dateOfBirth: '',
    gender: '',
    address: '',
  });

  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [showDocForm, setShowDocForm] = useState(false);
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [docForm, setDocForm] = useState({
    fullName: '',
    qualifications: '',
    specialization: 'General Medicine',
    department: 'General Medicine',
    experienceYears: 5,
    consultationFee: 600,
    availableDays: 'Mon,Tue,Wed,Thu,Fri',
    startTime: '09:00',
    endTime: '14:00',
    contactPhone: '',
    contactEmail: '',
    bio: '',
    availabilityStatus: 'Active' as DoctorAvailabilityStatus,
    isInOperation: false,
    operationDetails: '',
    operationRoom: '',
    operationStartTime: '',
    operationExpectedEnd: '',
    isConfirmed: true,
    isActive: true,
  });

  const [appointments, setAppointments] = useState<AppointmentRow[]>([]);
  const [apptFilter, setApptFilter] = useState('all');
  const [showVisitForm, setShowVisitForm] = useState(false);
  const [visitForm, setVisitForm] = useState({
    patientId: '',
    doctorId: '',
    appointmentDate: new Date().toISOString().slice(0, 10),
    appointmentTime: '10:00',
    status: 'Confirmed' as AppointmentRow['status'],
    reason: '',
    notes: '',
  });
  const [editingApptId, setEditingApptId] = useState<number | null>(null);
  const [editApptForm, setEditApptForm] = useState({
    appointmentDate: '',
    appointmentTime: '',
    status: 'Confirmed' as AppointmentRow['status'],
    reason: '',
    notes: '',
  });

  const [rooms, setRooms] = useState<RoomRow[]>([]);
  const [editingRoomId, setEditingRoomId] = useState<number | null>(null);
  const [roomForm, setRoomForm] = useState({
    roomNumber: '',
    roomType: 'Private Room',
    floor: '1',
    dailyRate: 2500,
    status: 'Available' as RoomRow['status'],
    notes: '',
  });

  const [admissions, setAdmissions] = useState<AdmissionRow[]>([]);
  const [admForm, setAdmForm] = useState({
    patientId: '',
    roomId: '',
    admittedAt: new Date().toISOString().slice(0, 10),
    reason: '',
  });

  const [analytics, setAnalytics] = useState<ExtendedHospitalAnalytics | null>(null);
  const [analyticsFilters, setAnalyticsFilters] = useState<AnalyticsFilters>({
    range: 'all',
    dateFrom: '',
    dateTo: '',
    doctorId: '',
    status: 'all',
  });
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [queueTokens, setQueueTokens] = useState<QueueTokenRow[]>([]);
  const [feedbackList, setFeedbackList] = useState<FeedbackRow[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRow[]>([]);
  const [operations, setOperations] = useState<OperationRow[]>([]);
  const [showOpForm, setShowOpForm] = useState(false);
  const [opForm, setOpForm] = useState({
    patientId: '',
    doctorId: '',
    procedureName: '',
    operatingRoom: 'OT-1',
    scheduledDate: new Date().toISOString().slice(0, 10),
    scheduledTime: '10:00',
    status: 'Scheduled' as OperationStatus,
    notes: '',
  });

  const [bills, setBills] = useState<BillRow[]>([]);
  const [printBill, setPrintBill] = useState<BillRow | null>(null);
  const [payBillModal, setPayBillModal] = useState<BillRow | null>(null);
  const [graceBillModal, setGraceBillModal] = useState<BillRow | null>(null);
  const [graceUntil, setGraceUntil] = useState('');
  const [graceReason, setGraceReason] = useState('');
  const [billPatientId, setBillPatientId] = useState('');
  const [billDueDate, setBillDueDate] = useState(() =>
    new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)
  );
  const [billNotes, setBillNotes] = useState('');
  const [billItems, setBillItems] = useState<
    Array<{ description: string; category: 'consultation' | 'room' | 'service'; quantity: number; unitPrice: number }>
  >([{ description: 'Doctor Consultation', category: 'consultation', quantity: 1, unitPrice: 800 }]);

  const [notifications, setNotifications] = useState<Array<Record<string, unknown>>>([]);
  const [manualNotif, setManualNotif] = useState({ patientId: '', subject: '', message: '' });

  const [uploadedReports, setUploadedReports] = useState<UploadedReportRow[]>([]);
  const [csvForm, setCsvForm] = useState({ reportName: '', category: 'General', fileName: '', notes: '', csvText: '' });

  const [reports, setReports] = useState<{
    appointmentsByStatus: Array<{ status: string; count: number }>;
    doctorStats: Array<{ full_name: string; appointments: number }>;
    roomOccupancy: Array<{ status: string; count: number }>;
    billingSummary: Array<{ payment_status: string; count: number; total: number }>;
    subscriptionStats: Array<{ plan_name: string; count: number }>;
  } | null>(null);

  const [settingsForm, setSettingsForm] = useState({
    hospitalName: settings.hospitalName,
    tagline: settings.tagline,
    address: settings.address,
    city: settings.city,
    phone: settings.phone,
    receptionPhone: settings.receptionPhone,
    emergencyPhone: settings.emergencyPhone,
    officialEmail: settings.officialEmail,
    upiId: settings.upiId || 'royalshospital@upi',
    consultationHours: settings.consultationHours,
  });

  const [profileForm, setProfileForm] = useState({ fullName: user.fullName, mobile: '' });
  const [auditLogs, setAuditLogs] = useState<Array<Record<string, unknown>>>([]);
  const [dbHealth, setDbHealth] = useState<DatabaseHealth | null>(null);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const flash = (type: 'ok' | 'err', text: string) => setNotice({ type, text });

  const buildAnalyticsQuery = useCallback((f: AnalyticsFilters) => {
    const params = new URLSearchParams();
    if (f.range && f.range !== 'all') params.set('range', f.range);
    if (f.range === 'custom') {
      if (f.dateFrom) params.set('dateFrom', f.dateFrom);
      if (f.dateTo) params.set('dateTo', f.dateTo);
    }
    if (f.doctorId) params.set('doctorId', f.doctorId);
    if (f.status && f.status !== 'all') params.set('status', f.status);
    const qs = params.toString();
    return qs ? `/api/admin/analytics?${qs}` : '/api/admin/analytics';
  }, []);

  const loadAnalytics = useCallback(
    async (f: AnalyticsFilters) => {
      try {
        const res = await apiRequest<ExtendedHospitalAnalytics>(buildAnalyticsQuery(f));
        setAnalytics(res);
      } catch (err) {
        flash('err', err instanceof Error ? err.message : 'Unable to refresh analytics.');
      }
    },
    [buildAnalyticsQuery]
  );

  const loadAll = useCallback(async () => {
    try {
      const [
        dashRes,
        analyticsRes,
        patRes,
        docRes,
        apptRes,
        roomRes,
        admRes,
        opRes,
        staffRes,
        queueRes,
        feedbackRes,
        ticketRes,
        billRes,
        notifRes,
        repRes,
        profRes,
        auditRes,
        dbHealthRes,
        csvUploadsRes,
        adminSettingsRes,
      ] = await Promise.all([
        apiRequest<{
          stats: Record<string, number>;
          dailyTrend: Array<{ date: string; count: number }>;
          recentAppointments: AppointmentRow[];
          smtpConfigured: boolean;
        }>('/api/admin/dashboard'),
        apiRequest<ExtendedHospitalAnalytics>(buildAnalyticsQuery(analyticsFilters)),
        apiRequest<{ patients: Array<Record<string, unknown>> }>('/api/admin/patients'),
        apiRequest<{ doctors: Doctor[] }>('/api/admin/doctors'),
        apiRequest<{ appointments: AppointmentRow[] }>('/api/admin/appointments'),
        apiRequest<{ rooms: RoomRow[] }>('/api/admin/rooms'),
        apiRequest<{ admissions: AdmissionRow[] }>('/api/admin/admissions'),
        apiRequest<{ operations: OperationRow[] }>('/api/admin/operations'),
        apiRequest<{ staff: StaffRow[] }>('/api/admin/staff'),
        apiRequest<{ tokens: QueueTokenRow[] }>('/api/admin/queue'),
        apiRequest<{ feedback: FeedbackRow[] }>('/api/admin/feedback'),
        apiRequest<{ tickets: SupportTicketRow[] }>('/api/admin/tickets'),
        apiRequest<{ bills: BillRow[] }>('/api/admin/bills'),
        apiRequest<{ notifications: Array<Record<string, unknown>>; smtpConfigured: boolean }>(
          '/api/admin/notifications'
        ),
        apiRequest<NonNullable<typeof reports>>('/api/admin/reports'),
        apiRequest<{ profile: { full_name: string; mobile: string } }>('/api/admin/profile'),
        apiRequest<{ logs: Array<Record<string, unknown>> }>('/api/admin/audit-logs'),
        apiRequest<DatabaseHealth>('/api/admin/database/health'),
        apiRequest<{ reports: UploadedReportRow[] }>('/api/admin/reports/csv-uploads').catch(() => ({ reports: [] })),
        apiRequest<{ settings: HospitalSettings }>('/api/admin/settings').catch(() => null),
      ]);

      setUploadedReports(csvUploadsRes.reports || []);
      if (adminSettingsRes?.settings) {
        const s = adminSettingsRes.settings;
        setSettingsForm({
          hospitalName: s.hospitalName || settings.hospitalName,
          tagline: s.tagline || '',
          address: s.address || '',
          city: s.city || '',
          phone: s.phone || '',
          receptionPhone: s.receptionPhone || '',
          emergencyPhone: s.emergencyPhone || '',
          officialEmail: s.officialEmail || '',
          upiId: s.upiId || 'royalshospital@upi',
          consultationHours: s.consultationHours || '',
        });
      }
      setStats(dashRes.stats);
      setDailyTrend(dashRes.dailyTrend);
      setRecentAppointments(dashRes.recentAppointments);
      setSmtpConfigured(dashRes.smtpConfigured);
      setAnalytics(analyticsRes);
      setPatients(patRes.patients);
      setDoctors(docRes.doctors);
      setAppointments(apptRes.appointments);
      setRooms(roomRes.rooms);
      setAdmissions(admRes.admissions);
      setOperations(opRes.operations);
      setStaff(staffRes.staff);
      setQueueTokens(queueRes.tokens);
      setFeedbackList(feedbackRes.feedback);
      setTickets(ticketRes.tickets);
      setBills(billRes.bills);
      setNotifications(notifRes.notifications);
      setReports(repRes);
      setProfileForm({
        fullName: profRes.profile.full_name || user.fullName,
        mobile: profRes.profile.mobile || '',
      });
      setAuditLogs(auditRes.logs);
      setDbHealth(dbHealthRes);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to load admin data.');
    }
  }, [user.fullName, buildAnalyticsQuery, analyticsFilters]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAnalyticsFiltersChange = (next: AnalyticsFilters) => {
    setAnalyticsFilters(next);
    void loadAnalytics(next);
  };

  useEffect(() => {
    setSettingsForm({
      hospitalName: settings.hospitalName,
      tagline: settings.tagline,
      address: settings.address,
      city: settings.city,
      phone: settings.phone,
      receptionPhone: settings.receptionPhone,
      emergencyPhone: settings.emergencyPhone,
      officialEmail: settings.officialEmail,
      consultationHours: settings.consultationHours,
      upiId: settings.upiId || 'royalshospital@upi',
    });
  }, [settings]);

  // Actions
  const togglePatientStatus = async (id: number, isActive: boolean) => {
    try {
      await apiRequest(`/api/admin/patients/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive }),
      });
      flash('ok', `Patient account ${isActive ? 'reactivated' : 'deactivated'}.`);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const viewPatientDetail = async (id: number) => {
    try {
      const detail = await apiRequest<NonNullable<typeof selectedPatient>>(
        `/api/admin/patients/${id}`
      );
      setSelectedPatient(detail);
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to load patient record.');
    }
  };

  const openEditPatient = (p: Record<string, unknown>) => {
    setEditingPatientId(Number(p.id));
    setPatientEditForm({
      fullName: String(p.full_name || ''),
      email: String(p.email || ''),
      mobile: String(p.mobile || ''),
      dateOfBirth: p.date_of_birth ? String(p.date_of_birth) : '',
      gender: p.gender ? String(p.gender) : '',
      address: p.address ? String(p.address) : '',
    });
  };

  const submitPatientEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingPatientId) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/patients/${editingPatientId}`, {
        method: 'PUT',
        body: JSON.stringify({
          fullName: patientEditForm.fullName,
          email: patientEditForm.email,
          mobile: patientEditForm.mobile,
          dateOfBirth: patientEditForm.dateOfBirth || undefined,
          gender: patientEditForm.gender || undefined,
          address: patientEditForm.address,
        }),
      });
      flash('ok', res.message);
      const updatedId = editingPatientId;
      setEditingPatientId(null);
      await loadAll();
      if (selectedPatient && Number(selectedPatient.patient.id) === updatedId) {
        await viewPatientDetail(updatedId);
      }
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update patient details.');
    }
  };

  const submitDoctor = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingDocId) {
        await apiRequest(`/api/admin/doctors/${editingDocId}`, {
          method: 'PUT',
          body: JSON.stringify(docForm),
        });
        flash('ok', 'Doctor details updated.');
      } else {
        await apiRequest('/api/admin/doctors', {
          method: 'POST',
          body: JSON.stringify(docForm),
        });
        flash('ok', 'Doctor added to directory.');
      }
      setShowDocForm(false);
      setEditingDocId(null);
      onDoctorsUpdated();
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not save doctor.');
    }
  };

  const removeDoctor = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/doctors/${id}`, {
        method: 'DELETE',
      });
      flash('ok', res.message);
      onDoctorsUpdated();
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const updateDoctorStatus = async (doctorId: number, availabilityStatus: DoctorAvailabilityStatus) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/doctors/${doctorId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ availabilityStatus }),
      });
      flash('ok', res.message);
      onDoctorsUpdated();
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Status update failed.');
    }
  };

  const copyUserLoginLink = async () => {
    const url = `${window.location.origin}/login`;
    try {
      await navigator.clipboard.writeText(url);
      flash('ok', `User / Patient login link copied (${url}). Share this so any patient can sign in or register from their own device.`);
    } catch {
      flash('ok', `Share this User / Patient login link with patients: ${url}`);
    }
  };

  const handleDoctorPhotoUpload = (doctorId: number, file: File | undefined) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      flash('err', 'Doctor photo must be under 2 MB (PNG, JPEG, or WebP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest(`/api/admin/doctors/${doctorId}/avatar`, {
          method: 'POST',
          body: JSON.stringify({ dataUrl: String(reader.result) }),
        });
        flash('ok', 'Doctor photo uploaded.');
        onDoctorsUpdated();
        await loadAll();
      } catch (err) {
        flash('err', err instanceof Error ? err.message : 'Doctor photo upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const submitVisit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/appointments', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(visitForm.patientId),
          doctorId: Number(visitForm.doctorId),
          appointmentDate: visitForm.appointmentDate,
          appointmentTime: visitForm.appointmentTime,
          status: visitForm.status,
          reason: visitForm.reason,
          notes: visitForm.notes,
        }),
      });
      flash('ok', res.message);
      setShowVisitForm(false);
      setVisitForm({
        patientId: '',
        doctorId: '',
        appointmentDate: new Date().toISOString().slice(0, 10),
        appointmentTime: '10:00',
        status: 'Confirmed',
        reason: '',
        notes: '',
      });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not record patient visit.');
    }
  };

  const saveEditedVisit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingApptId) return;
    try {
      await apiRequest(`/api/admin/appointments/${editingApptId}`, {
        method: 'PATCH',
        body: JSON.stringify(editApptForm),
      });
      flash('ok', `Visit #${editingApptId} details updated.`);
      setEditingApptId(null);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update visit details.');
    }
  };

  const updateApptStatus = async (
    id: number,
    status: AppointmentRow['status'],
    appointmentDate?: string,
    appointmentTime?: string
  ) => {
    try {
      await apiRequest(`/api/admin/appointments/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, appointmentDate, appointmentTime }),
      });
      flash('ok', `Appointment #${id} updated to ${status}.`);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const addRoom = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (editingRoomId) {
        await apiRequest(`/api/admin/rooms/${editingRoomId}`, {
          method: 'PUT',
          body: JSON.stringify(roomForm),
        });
        flash('ok', `Room ${roomForm.roomNumber} updated.`);
        setEditingRoomId(null);
      } else {
        await apiRequest('/api/admin/rooms', {
          method: 'POST',
          body: JSON.stringify(roomForm),
        });
        flash('ok', `Room ${roomForm.roomNumber} added.`);
      }
      setRoomForm({
        roomNumber: '',
        roomType: 'Private Room',
        floor: '1',
        dailyRate: 2500,
        status: 'Available',
        notes: '',
      });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not save room.');
    }
  };

  const deleteRoom = async (room: RoomRow) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/rooms/${room.id}`, {
        method: 'DELETE',
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not delete room.');
    }
  };

  const updateRoomStatus = async (room: RoomRow, status: RoomRow['status']) => {
    try {
      await apiRequest(`/api/admin/rooms/${room.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          roomNumber: room.room_number,
          roomType: room.room_type,
          floor: room.floor,
          dailyRate: room.daily_rate,
          status,
          notes: room.notes,
        }),
      });
      flash('ok', `Room ${room.room_number} marked ${status}.`);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const submitAdmission = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/admissions', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(admForm.patientId),
          roomId: Number(admForm.roomId),
          admittedAt: admForm.admittedAt,
          reason: admForm.reason,
        }),
      });
      flash('ok', res.message);
      setAdmForm({ ...admForm, patientId: '', roomId: '', reason: '' });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Admission failed.');
    }
  };

  const dischargePatient = async (admId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/admissions/${admId}/discharge`, {
        method: 'POST',
        body: JSON.stringify({ dischargedAt: new Date().toISOString().slice(0, 10) }),
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Discharge failed.');
    }
  };

  const submitOperation = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/operations', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(opForm.patientId),
          doctorId: Number(opForm.doctorId),
          procedureName: opForm.procedureName,
          operatingRoom: opForm.operatingRoom,
          scheduledDate: opForm.scheduledDate,
          scheduledTime: opForm.scheduledTime,
          status: opForm.status,
          notes: opForm.notes,
        }),
      });
      flash('ok', res.message);
      setOpForm({
        patientId: '',
        doctorId: '',
        procedureName: '',
        operatingRoom: 'OT-1',
        scheduledDate: new Date().toISOString().slice(0, 10),
        scheduledTime: '10:00',
        status: 'Scheduled',
        notes: '',
      });
      setShowOpForm(false);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to record operation.');
    }
  };

  const updateOperationStatus = async (opId: number, status: OperationStatus) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/operations/${opId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to update operation status.');
    }
  };

  const removeOperation = async (opId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/operations/${opId}`, {
        method: 'DELETE',
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Unable to remove operation.');
    }
  };

  const createBill = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/bills', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(billPatientId),
          dueDate: billDueDate || undefined,
          notes: billNotes,
          items: billItems.map((i) => ({
            ...i,
            quantity: Number(i.quantity),
            unitPrice: Number(i.unitPrice),
          })),
        }),
      });
      flash('ok', res.message);
      setBillNotes('');
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Bill creation failed.');
    }
  };

  const markBillPaid = async (
    billId: number,
    payload: { method: 'cash' | 'upi'; upiId?: string; referenceId?: string }
  ) => {
    const res = await apiRequest<{ message: string }>(`/api/admin/bills/${billId}/mark-paid`, {
      method: 'POST',
      body: JSON.stringify({
        method: payload.method,
        upiId: payload.upiId,
        referenceId: payload.referenceId,
      }),
    });
    flash('ok', res.message);
    await loadAll();
  };

  const submitGracePeriod = async (e: FormEvent) => {
    e.preventDefault();
    if (!graceBillModal) return;
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/bills/${graceBillModal.id}/grace`, {
        method: 'PATCH',
        body: JSON.stringify({ graceUntil, graceReason }),
      });
      flash('ok', res.message);
      setGraceBillModal(null);
      setGraceUntil('');
      setGraceReason('');
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update grace period.');
    }
  };

  const refundBill = async (billId: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/bills/${billId}/refund`, {
        method: 'POST',
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Refund failed.');
    }
  };

  const sendManualNotification = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/notifications/send', {
        method: 'POST',
        body: JSON.stringify({
          patientId: Number(manualNotif.patientId),
          subject: manualNotif.subject,
          message: manualNotif.message,
        }),
      });
      flash('ok', res.message);
      setManualNotif({ patientId: '', subject: '', message: '' });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to send.');
    }
  };

  const saveSettings = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settingsForm),
      });
      flash('ok', res.message);
      onSettingsUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not save settings.');
    }
  };

  const saveAdminProfile = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/profile', {
        method: 'PUT',
        body: JSON.stringify(profileForm),
      });
      flash('ok', res.message);
      onUserUpdated();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAvatarUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        await apiRequest('/api/uploads/avatar', {
          method: 'POST',
          body: JSON.stringify({ dataUrl: String(reader.result) }),
        });
        flash('ok', 'Administrator profile photo updated.');
        onUserUpdated();
      } catch (err) {
        flash('err', err instanceof Error ? err.message : 'Upload failed.');
      }
    };
    reader.readAsDataURL(file);
  };

  const changeAdminPassword = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: curPwd, newPassword: newPwd }),
      });
      flash('ok', res.message);
      setCurPwd('');
      setNewPwd('');
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Password change failed.');
    }
  };

  const cleanupDatabase = async () => {
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/database/cleanup', {
        method: 'POST',
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Database cleanup failed.');
    }
  };

  const exportDatabaseBackup = async () => {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadProtectedFile(
        '/api/admin/database/export',
        `royals-hospital-backup-${stamp}.json`
      );
      flash('ok', 'Structured JSON backup downloaded (password hashes and tokens excluded).');
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Backup export failed.');
    }
  };

  useEffect(() => {
    if (refreshTick && refreshTick > 0) void loadAll();
  }, [refreshTick, loadAll]);

  useEffect(() => {
    if (!externalTab) return;
    const valid: AdminTab[] = [
      'dashboard', 'analytics', 'patients', 'doctors', 'appointments', 'queue', 'rooms',
      'admissions', 'discharge', 'operations', 'staff', 'billing',
      'feedback', 'helpdesk', 'notifications', 'assistant', 'reports', 'settings', 'profile',
    ];
    if (valid.includes(externalTab as AdminTab)) setTab(externalTab as AdminTab);
    onClearExternalTab?.();
  }, [externalTab, onClearExternalTab]);

  const setPatientApproval = async (patientId: number, approvalStatus: 'Pending' | 'Confirmed') => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/patients/${patientId}/approval`, {
        method: 'PATCH',
        body: JSON.stringify({ approvalStatus }),
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not update approval status.');
    }
  };

  const assignDoctorToPatient = async (patientId: number, doctorId: string) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/patients/${patientId}/assign-doctor`, {
        method: 'PATCH',
        body: JSON.stringify({ doctorId: doctorId ? Number(doctorId) : null }),
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not assign doctor.');
    }
  };

  const notifySinglePatient = async (patientId: number, patientName: string) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/patients/${patientId}/notify`, {
        method: 'POST',
        body: JSON.stringify({
          subject: `Hospital Account Update — ${settings.hospitalName}`,
          message: `Hello ${patientName}, this is a regular update from ${settings.hospitalName}. Please sign in to check your appointments, assigned doctor, rooms, and billing status.`,
        }),
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Failed to send notification.');
    }
  };

  const sendBroadcastNotification = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify(broadcastForm),
      });
      flash('ok', res.message);
      setBroadcastForm({ target: 'all', subject: '', message: '' });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Broadcast failed.');
    }
  };

  const handleCsvFileSelect = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && !file.type.includes('csv') && !file.type.includes('text')) {
      flash('err', 'Please choose a valid .csv report file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setCsvForm((prev) => ({
        ...prev,
        fileName: file.name,
        reportName: prev.reportName || file.name.replace(/\.csv$/i, ''),
        csvText: content,
      }));
    };
    reader.readAsText(file);
  };

  const submitCsvReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!csvForm.csvText.trim()) {
      flash('err', 'Please select a CSV file or paste CSV data first.');
      return;
    }
    try {
      const res = await apiRequest<{ message: string }>('/api/admin/reports/csv-uploads', {
        method: 'POST',
        body: JSON.stringify({
          reportName: csvForm.reportName.trim() || 'Uploaded Report',
          fileName: csvForm.fileName.trim() || 'report.csv',
          category: csvForm.category,
          notes: csvForm.notes,
          csvContent: csvForm.csvText,
        }),
      });
      flash('ok', res.message);
      setCsvForm({ reportName: '', category: 'General', fileName: '', notes: '', csvText: '' });
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Could not upload CSV report.');
    }
  };

  const deleteCsvReport = async (id: number) => {
    try {
      const res = await apiRequest<{ message: string }>(`/api/admin/reports/csv-uploads/${id}`, {
        method: 'DELETE',
      });
      flash('ok', res.message);
      await loadAll();
    } catch (err) {
      flash('err', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const pendingPatientsCount = patients.filter((p) => String(p.approval_status || 'Pending') === 'Pending').length;
  const filteredPatients = patients.filter((p) => {
    const q = patientSearch.trim().toLowerCase();
    const status = String(p.approval_status || 'Pending');
    const matchApproval = patientApprovalFilter === 'all' || status === patientApprovalFilter;
    const matchQuery =
      !q ||
      String(p.full_name).toLowerCase().includes(q) ||
      String(p.email).toLowerCase().includes(q) ||
      String(p.mobile).toLowerCase().includes(q);
    return matchApproval && matchQuery;
  });

  const filteredAppointments = appointments.filter(
    (a) => apptFilter === 'all' || a.status === apptFilter
  );

  const availableRooms = rooms.filter((r) => r.status === 'Available');

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row transition-colors">
      {/* Blue Left Sidebar */}
      <aside className="w-full lg:w-64 bg-blue-800 dark:bg-blue-950 text-white border-b lg:border-b-0 lg:border-r border-blue-900 flex flex-col no-print">
        <div className="px-5 py-5 border-b border-blue-700/70">
          <p className="font-display text-base font-bold text-white truncate">
            {settings.hospitalName}
          </p>
          <p className="text-xs text-blue-100 mt-0.5 truncate">Single Administrator Console</p>
        </div>
        <nav aria-label="Administrator sections" className="p-3 flex lg:flex-col gap-0.5 overflow-x-auto">
          {ADMIN_NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setNotice(null);
                setTab(item.id);
              }}
              className={`text-left px-3 py-2 text-sm rounded-md transition-colors whitespace-nowrap flex items-center justify-between gap-2 cursor-pointer ${
                tab === item.id
                  ? 'bg-white/20 text-white font-semibold'
                  : 'text-blue-100 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span>{item.label}</span>
              {item.id === 'patients' && pendingPatientsCount > 0 && (
                <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 tabular-nums">
                  {pendingPatientsCount}
                </span>
              )}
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
            {ADMIN_NAV.find((n) => n.id === tab)?.label}
          </h1>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => void copyUserLoginLink()}
              className="px-3 py-1.5 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 rounded-md whitespace-nowrap cursor-pointer"
            >
              Copy User Login Link
            </button>
            <ThemeToggle />
            <span className="text-xs text-slate-500 dark:text-slate-400 hidden sm:inline">{user.email}</span>
            <button
              type="button"
              onClick={onLogout}
              className="lg:hidden px-3 py-1.5 text-xs font-medium border border-slate-300 dark:border-slate-600 rounded-md"
            >
              Sign Out
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto space-y-6">
          {notice && (
            <div
              role="status"
              className={`p-3.5 rounded-md text-sm border ${
                notice.type === 'ok'
                  ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-100'
                  : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* 1. DASHBOARD */}
          {tab === 'dashboard' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Live Hospital Snapshot
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    Doctors: {stats.doctorsActive ?? 0} Active · {stats.doctorsBusy ?? 0} Busy · {stats.doctorsNotAttended ?? 0} Not Attended
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('operations')}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                  >
                    Manage Operations
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('analytics')}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                  >
                    Open Full Analytics
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: 'Total Booked', value: stats.totalAppointments ?? 0 },
                  { label: 'Completed Appts', value: stats.completedAppointments ?? 0 },
                  {
                    label: 'Pending / Confirmed',
                    value: (stats.pendingAppointments ?? 0) + (stats.confirmedAppointments ?? 0),
                  },
                  { label: 'Operations In Progress', value: stats.operationsInProgress ?? 0 },
                  { label: 'Completed Operations', value: stats.operationsCompleted ?? 0 },
                  { label: 'Active Admissions', value: stats.activeAdmissions ?? 0 },
                  { label: 'Available Rooms', value: stats.availableRooms ?? 0 },
                  { label: 'Occupied Rooms', value: stats.occupiedRooms ?? 0 },
                  { label: 'Registered Patients', value: stats.totalPatients ?? 0 },
                  { label: 'Paid Revenue', value: formatINR(stats.paidRevenue ?? 0) },
                ].map((kpi) => (
                  <div key={kpi.label} className="bg-white border border-slate-200 rounded-lg p-4">
                    <p className="text-xs text-slate-500">{kpi.label}</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900 tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {analytics && (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <button
                    type="button"
                    onClick={() => setTab('staff')}
                    className="text-left bg-white border border-slate-200 hover:border-sky-300 rounded-lg p-4 transition-colors"
                  >
                    <p className="text-xs text-slate-500">Active Staff</p>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {analytics.moduleCounts.activeStaff}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        / {analytics.moduleCounts.totalStaff} total
                      </span>
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('queue')}
                    className="text-left bg-white border border-slate-200 hover:border-sky-300 rounded-lg p-4 transition-colors"
                  >
                    <p className="text-xs text-slate-500">Today&apos;s Queue Waiting</p>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {analytics.moduleCounts.queueWaiting}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        · {analytics.moduleCounts.queueInConsultation} in consult
                      </span>
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('helpdesk')}
                    className="text-left bg-white border border-slate-200 hover:border-sky-300 rounded-lg p-4 transition-colors"
                  >
                    <p className="text-xs text-slate-500">Open Helpdesk Tickets</p>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {analytics.moduleCounts.openTickets}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('feedback')}
                    className="text-left bg-white border border-slate-200 hover:border-sky-300 rounded-lg p-4 transition-colors"
                  >
                    <p className="text-xs text-slate-500">Patient Rating</p>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {analytics.moduleCounts.totalReviews > 0
                        ? `${analytics.moduleCounts.avgRating} / 5`
                        : '—'}{' '}
                      <span className="text-xs font-normal text-slate-500">
                        ({analytics.moduleCounts.totalReviews} reviews)
                      </span>
                    </p>
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
                  <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                    7-Day Appointment Volume
                  </h2>
                  <HospitalChart
                    type="bar"
                    labels={dailyTrend.map((d) => d.date.slice(5))}
                    datasets={[
                      {
                        label: 'Appointments',
                        data: dailyTrend.map((d) => d.count),
                        backgroundColor: '#0284c7',
                      },
                    ]}
                    ariaLabel="Seven day appointment volume chart"
                  />
                </div>
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                    Room Occupancy
                  </h2>
                  <HospitalChart
                    type="doughnut"
                    labels={['Available', 'Occupied', 'Maintenance']}
                    datasets={[
                      {
                        label: 'Rooms',
                        data: [
                          stats.availableRooms ?? 0,
                          stats.occupiedRooms ?? 0,
                          stats.maintenanceRooms ?? 0,
                        ],
                        backgroundColor: ['#0284c7', '#0f172a', '#cbd5e1'],
                      },
                    ]}
                    ariaLabel="Room occupancy doughnut chart"
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
                  <h2 className="font-display text-sm font-semibold text-slate-900">
                    Recent Appointments
                  </h2>
                  <span className="text-xs text-slate-500 tabular-nums">
                    Verified Paid Revenue: {formatINR(stats.paidRevenue ?? 0)}
                  </span>
                </div>
                {recentAppointments.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No patient appointments yet. Patients can register at /register and book slots from the directory.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">ID</th>
                          <th className="px-6 py-3 font-medium">Patient</th>
                          <th className="px-6 py-3 font-medium">Doctor</th>
                          <th className="px-6 py-3 font-medium">Date & Time</th>
                          <th className="px-6 py-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {recentAppointments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-6 py-3 tabular-nums text-slate-500">#{a.id}</td>
                            <td className="px-6 py-3 font-medium text-slate-900">{a.patient_name}</td>
                            <td className="px-6 py-3 text-slate-700">{a.doctor_name}</td>
                            <td className="px-6 py-3 tabular-nums text-slate-700">
                              {a.appointment_date} · {a.appointment_time}
                            </td>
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

          {/* 2. SMART ANALYTICS (7 sub-tabs + filters + patient reports CSV) */}
          {tab === 'analytics' && analytics && (
            <AdminAnalyticsSection
              analytics={analytics}
              doctors={doctors}
              filters={analyticsFilters}
              onFiltersChange={handleAnalyticsFiltersChange}
              onOpenOperations={() => setTab('operations')}
              flash={flash}
            />
          )}

          {/* NEW HOSPITAL MODULES */}
          {tab === 'staff' && (
            <StaffManagementSection staff={staff} flash={flash} reload={loadAll} />
          )}

          {tab === 'queue' && (
            <QueueManagementSection
              tokens={queueTokens}
              patients={patients}
              doctors={doctors}
              flash={flash}
              reload={loadAll}
            />
          )}

          {tab === 'discharge' && (
            <DischargeManagementSection
              admissions={admissions}
              doctors={doctors}
              bills={bills}
              hospitalName={settings.hospitalName}
              flash={flash}
              reload={loadAll}
            />
          )}

          {tab === 'feedback' && (
            <FeedbackManagementSection feedback={feedbackList} flash={flash} reload={loadAll} />
          )}

          {tab === 'helpdesk' && (
            <HelpdeskManagementSection tickets={tickets} flash={flash} reload={loadAll} />
          )}

          {/* 3. PATIENTS */}
          {tab === 'patients' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="search"
                    value={patientSearch}
                    onChange={(e) => setPatientSearch(e.target.value)}
                    placeholder="Search patients by name, email, or mobile…"
                    className="w-full sm:w-72 px-3 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-md"
                  />
                  <div className="flex gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-md">
                    {([
                      { id: 'all' as const, label: `All (${patients.length})` },
                      { id: 'Pending' as const, label: `Pending (${pendingPatientsCount})` },
                      { id: 'Confirmed' as const, label: `Confirmed (${patients.length - pendingPatientsCount})` },
                    ]).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setPatientApprovalFilter(opt.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer whitespace-nowrap ${
                          patientApprovalFilter === opt.id
                            ? 'bg-white dark:bg-slate-900 text-blue-800 dark:text-blue-300 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {filteredPatients.length} patient record{filteredPatients.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {filteredPatients.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 dark:text-slate-400">
                    No patients match this filter. Newly registered/logged-in users appear in the Pending list for approval.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                        <tr>
                          <th className="px-4 py-3 font-medium">Patient</th>
                          <th className="px-4 py-3 font-medium">Approval</th>
                          <th className="px-4 py-3 font-medium">Assign Doctor</th>
                          <th className="px-4 py-3 font-medium">Room</th>
                          <th className="px-4 py-3 font-medium">History Check</th>
                          <th className="px-4 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredPatients.map((p) => {
                          const pId = Number(p.id);
                          const appStatus = String(p.approval_status || 'Pending');
                          const assignedDocId = p.assigned_doctor_id ? String(p.assigned_doctor_id) : '';
                          return (
                            <tr key={String(p.id)}>
                              <td className="px-4 py-3">
                                <p className="font-medium text-slate-900 dark:text-white">{String(p.full_name)}</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                                  {String(p.email)} · {String(p.mobile)}
                                </p>
                              </td>
                              <td className="px-4 py-3 text-xs">
                                <span className={`font-semibold ${appStatus === 'Confirmed' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
                                  {appStatus}
                                </span>
                                <div className="mt-1 flex gap-2">
                                  {appStatus !== 'Confirmed' ? (
                                    <button
                                      type="button"
                                      onClick={() => void setPatientApproval(pId, 'Confirmed')}
                                      className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => void setPatientApproval(pId, 'Pending')}
                                      className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                    >
                                      Keep Pending
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <select
                                  aria-label={`Assign doctor to ${String(p.full_name)}`}
                                  value={assignedDocId}
                                  onChange={(e) => void assignDoctorToPatient(pId, e.target.value)}
                                  className="px-2 py-1.5 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white max-w-[180px]"
                                >
                                  <option value="">Unassigned</option>
                                  {doctors.map((d) => (
                                    <option key={d.id} value={String(d.id)}>
                                      {d.full_name} ({d.specialization})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="px-4 py-3 text-xs">
                                {p.active_room_number ? (
                                  <span className="font-medium text-blue-700 dark:text-blue-400">
                                    Room {String(p.active_room_number)}
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setAdmForm((prev) => ({ ...prev, patientId: String(pId) }));
                                      setTab('admissions');
                                    }}
                                    className="text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                  >
                                    + Assign Room
                                  </button>
                                )}
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                {Number(p.details_verified) === 1 ? 'Verified' : 'Not yet'}
                              </td>
                              <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap text-xs">
                                <button
                                  type="button"
                                  onClick={() => void notifySinglePatient(pId, String(p.full_name))}
                                  className="font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                                >
                                  Send Email
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditPatient(p)}
                                  className="font-medium text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void viewPatientDetail(pId)}
                                  className="font-medium text-slate-700 dark:text-slate-300 hover:underline cursor-pointer"
                                >
                                  Record
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void togglePatientStatus(pId, p.is_active !== 1)}
                                  className="font-medium text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                                >
                                  {p.is_active === 1 ? 'Deactivate' : 'Reactivate'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Send regular broadcast emails strictly to each patient's personal email */}
              <form
                onSubmit={sendBroadcastNotification}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-3"
              >
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Send Regular Email Notification to Users / Patients
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Each notification is sent strictly to that user’s registered personal email address only.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <select
                    value={broadcastForm.target}
                    onChange={(e) => setBroadcastForm({ ...broadcastForm, target: e.target.value as 'all' | 'pending' | 'confirmed' })}
                    className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  >
                    <option value="all">All Active Patients</option>
                    <option value="pending">Pending Approval List Only</option>
                    <option value="confirmed">Confirmed List Only</option>
                  </select>
                  <input
                    required
                    placeholder="Email subject"
                    value={broadcastForm.subject}
                    onChange={(e) => setBroadcastForm({ ...broadcastForm, subject: e.target.value })}
                    className="sm:col-span-3 px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  />
                </div>
                <textarea
                  required
                  rows={2}
                  placeholder="Write update message for patients…"
                  value={broadcastForm.message}
                  onChange={(e) => setBroadcastForm({ ...broadcastForm, message: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    Send Notification Batch
                  </button>
                </div>
              </form>

              {editingPatientId !== null && (
                <form
                  onSubmit={submitPatientEdit}
                  className="bg-white border border-sky-200 rounded-lg p-6 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-base font-semibold text-slate-900">
                      Update User / Patient Details (#{editingPatientId})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingPatientId(null)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <div>
                      <label htmlFor="edit-pat-name" className="block text-xs text-slate-600 mb-1">
                        Full name
                      </label>
                      <input
                        id="edit-pat-name"
                        required
                        value={patientEditForm.fullName}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, fullName: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-pat-email" className="block text-xs text-slate-600 mb-1">
                        Email address
                      </label>
                      <input
                        id="edit-pat-email"
                        type="email"
                        required
                        value={patientEditForm.email}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, email: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-pat-mobile" className="block text-xs text-slate-600 mb-1">
                        Mobile number
                      </label>
                      <input
                        id="edit-pat-mobile"
                        required
                        value={patientEditForm.mobile}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, mobile: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-pat-dob" className="block text-xs text-slate-600 mb-1">
                        Date of birth
                      </label>
                      <input
                        id="edit-pat-dob"
                        type="date"
                        value={patientEditForm.dateOfBirth}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, dateOfBirth: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      />
                    </div>
                    <div>
                      <label htmlFor="edit-pat-gender" className="block text-xs text-slate-600 mb-1">
                        Gender
                      </label>
                      <select
                        id="edit-pat-gender"
                        value={patientEditForm.gender}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, gender: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="">Prefer not to say</option>
                        <option value="Female">Female</option>
                        <option value="Male">Male</option>
                        <option value="Non-binary">Non-binary</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="edit-pat-address" className="block text-xs text-slate-600 mb-1">
                        Address
                      </label>
                      <input
                        id="edit-pat-address"
                        value={patientEditForm.address}
                        onChange={(e) =>
                          setPatientEditForm({ ...patientEditForm, address: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingPatientId(null)}
                      className="px-3 py-2 text-xs text-slate-600 border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                    >
                      Save User Details
                    </button>
                  </div>
                </form>
              )}

              {selectedPatient && (
                <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="font-display text-lg font-semibold text-slate-900">
                        {String(selectedPatient.patient.full_name)}
                      </h3>
                      <p className="text-xs text-slate-600">
                        {String(selectedPatient.patient.email)} · {String(selectedPatient.patient.mobile)} · Registered{' '}
                        {String(selectedPatient.patient.created_at).slice(0, 10)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedPatient(null)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 mb-1">Appointments ({selectedPatient.appointments.length})</p>
                      {selectedPatient.appointments.slice(0, 4).map((a) => (
                        <p key={a.id} className="text-slate-600 tabular-nums">
                          {a.appointment_date} · {a.doctor_name} ({a.status})
                        </p>
                      ))}
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900 mb-1">Admissions ({selectedPatient.admissions.length})</p>
                      {selectedPatient.admissions.slice(0, 4).map((adm) => (
                        <p key={adm.id} className="text-slate-600 tabular-nums">
                          Room {adm.room_number} · {adm.status}
                        </p>
                      ))}
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900 mb-1">Bills ({selectedPatient.bills.length})</p>
                      {selectedPatient.bills.slice(0, 4).map((b) => (
                        <p key={b.id} className="text-slate-600 tabular-nums">
                          {b.bill_number} · {formatINR(b.total_amount)} ({b.payment_status})
                        </p>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 3. DOCTORS */}
          {tab === 'doctors' && (
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <p className="text-xs text-slate-600">
                  Doctors do not have login accounts. Only confirmed and active doctors appear publicly.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingDocId(null);
                    setDocForm({
                      fullName: '',
                      qualifications: '',
                      specialization: 'General Medicine',
                      department: 'General Medicine',
                      experienceYears: 5,
                      consultationFee: 600,
                      availableDays: 'Mon,Tue,Wed,Thu,Fri',
                      startTime: '09:00',
                      endTime: '14:00',
                      contactPhone: '',
                      contactEmail: '',
                      bio: '',
                      availabilityStatus: 'Active',
                      isConfirmed: true,
                      isActive: true,
                      isInOperation: false,
                      operationDetails: '',
                      operationRoom: '',
                      operationStartTime: '',
                      operationExpectedEnd: '',
                    });
                    setShowDocForm(true);
                  }}
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Add Doctor
                </button>
              </div>

              {showDocForm && (
                <form
                  onSubmit={submitDoctor}
                  className="bg-white border border-slate-200 rounded-lg p-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  <input
                    required
                    placeholder="Full name (e.g., Dr. A. Verma)"
                    value={docForm.fullName}
                    onChange={(e) => setDocForm({ ...docForm, fullName: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    required
                    placeholder="Qualifications (e.g., MBBS, MD)"
                    value={docForm.qualifications}
                    onChange={(e) => setDocForm({ ...docForm, qualifications: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    required
                    placeholder="Specialization"
                    value={docForm.specialization}
                    onChange={(e) => setDocForm({ ...docForm, specialization: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    required
                    placeholder="Department"
                    value={docForm.department}
                    onChange={(e) => setDocForm({ ...docForm, department: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    placeholder="Experience (years)"
                    value={docForm.experienceYears}
                    onChange={(e) => setDocForm({ ...docForm, experienceYears: Number(e.target.value) })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    placeholder="Fee (INR)"
                    value={docForm.consultationFee}
                    onChange={(e) => setDocForm({ ...docForm, consultationFee: Number(e.target.value) })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    required
                    placeholder="Days (Mon,Tue,Wed,Thu,Fri)"
                    value={docForm.availableDays}
                    onChange={(e) => setDocForm({ ...docForm, availableDays: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    type="time"
                    required
                    value={docForm.startTime}
                    onChange={(e) => setDocForm({ ...docForm, startTime: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    type="time"
                    required
                    value={docForm.endTime}
                    onChange={(e) => setDocForm({ ...docForm, endTime: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    placeholder="Short bio"
                    value={docForm.bio}
                    onChange={(e) => setDocForm({ ...docForm, bio: e.target.value })}
                    className="sm:col-span-2 lg:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <div>
                    <label htmlFor="doc-availability-status" className="sr-only">
                      Doctor availability status
                    </label>
                    <select
                      id="doc-availability-status"
                      value={docForm.availabilityStatus}
                      onChange={(e) =>
                        setDocForm({
                          ...docForm,
                          availabilityStatus: e.target.value as DoctorAvailabilityStatus,
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Active">Status: Active</option>
                      <option value="Busy">Status: Busy</option>
                      <option value="Not Attended">Status: Not Attended</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={docForm.isConfirmed}
                      onChange={(e) => setDocForm({ ...docForm, isConfirmed: e.target.checked })}
                    />
                    Admin Confirmed
                  </label>
                  <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={docForm.isActive}
                      onChange={(e) => setDocForm({ ...docForm, isActive: e.target.checked })}
                    />
                    Active in Directory
                  </label>
                  <label className="flex items-center gap-2 text-xs font-semibold text-rose-700 dark:text-rose-400">
                    <input
                      type="checkbox"
                      checked={docForm.isInOperation}
                      onChange={(e) => setDocForm({ ...docForm, isInOperation: e.target.checked })}
                    />
                    Currently in Operation (Show location to users)
                  </label>

                  {docForm.isInOperation && (
                    <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 p-3.5 rounded-md bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800">
                      <input
                        placeholder="Operating Room / OT (e.g. OT-1)"
                        value={docForm.operationRoom}
                        onChange={(e) => setDocForm({ ...docForm, operationRoom: e.target.value })}
                        className="px-3 py-2 text-xs border border-rose-200 dark:border-rose-700 rounded-md bg-white dark:bg-slate-900"
                      />
                      <input
                        placeholder="Operation / procedure details"
                        value={docForm.operationDetails}
                        onChange={(e) => setDocForm({ ...docForm, operationDetails: e.target.value })}
                        className="px-3 py-2 text-xs border border-rose-200 dark:border-rose-700 rounded-md bg-white dark:bg-slate-900"
                      />
                      <input
                        placeholder="Start time (e.g. 10:00 AM)"
                        value={docForm.operationStartTime}
                        onChange={(e) => setDocForm({ ...docForm, operationStartTime: e.target.value })}
                        className="px-3 py-2 text-xs border border-rose-200 dark:border-rose-700 rounded-md bg-white dark:bg-slate-900"
                      />
                      <input
                        placeholder="Expected end (e.g. 12:30 PM)"
                        value={docForm.operationExpectedEnd}
                        onChange={(e) => setDocForm({ ...docForm, operationExpectedEnd: e.target.value })}
                        className="px-3 py-2 text-xs border border-rose-200 dark:border-rose-700 rounded-md bg-white dark:bg-slate-900"
                      />
                    </div>
                  )}

                  <div className="flex gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => setShowDocForm(false)}
                      className="px-3 py-2 text-xs text-slate-600 dark:text-slate-300 border border-slate-300 dark:border-slate-600 rounded-md cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                    >
                      {editingDocId ? 'Save Changes' : 'Create Doctor'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {doctors.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No doctors uploaded yet. Click &ldquo;Add Doctor&rdquo; above to publish doctor details and photos.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-5 py-3 font-medium">Doctor</th>
                          <th className="px-5 py-3 font-medium">Department</th>
                          <th className="px-5 py-3 font-medium text-right">Fee</th>
                          <th className="px-5 py-3 font-medium">Schedule</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {doctors.map((d) => {
                          const initials = d.full_name
                            .replace(/^Dr\.\s*/i, '')
                            .split(' ')
                            .slice(0, 2)
                            .map((n) => n[0])
                            .join('');
                          return (
                            <tr key={d.id}>
                              <td className="px-5 py-3">
                                <div className="flex items-center gap-3">
                                  <div className="w-10 h-10 rounded-md overflow-hidden bg-slate-100 border border-slate-200 shrink-0 flex items-center justify-center">
                                    {d.avatar_path ? (
                                      <img
                                        src={d.avatar_path}
                                        alt={d.full_name}
                                        className="w-full h-full object-cover object-top"
                                      />
                                    ) : (
                                      <span className="font-display text-xs font-semibold text-sky-800">
                                        {initials || 'DR'}
                                      </span>
                                    )}
                                  </div>
                                  <div>
                                    <p className="font-medium text-slate-900">{d.full_name}</p>
                                    <p className="text-xs text-slate-500">{d.qualifications}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-3 text-slate-700">
                                {d.specialization} · {d.department}
                              </td>
                              <td className="px-5 py-3 text-right tabular-nums text-slate-900">
                                {formatINR(d.consultation_fee)}
                              </td>
                              <td className="px-5 py-3 text-xs tabular-nums text-slate-600">
                                {d.available_days} · {d.start_time}–{d.end_time}
                              </td>
                              <td className="px-5 py-3 text-xs">
                                <label htmlFor={`doc-status-${d.id}`} className="sr-only">
                                  Availability status for {d.full_name}
                                </label>
                                <select
                                  id={`doc-status-${d.id}`}
                                  value={d.availability_status || 'Active'}
                                  onChange={(e) =>
                                    void updateDoctorStatus(
                                      d.id,
                                      e.target.value as DoctorAvailabilityStatus
                                    )
                                  }
                                  className={`px-2 py-1 text-xs font-medium border rounded-md bg-white ${
                                    d.availability_status === 'Busy'
                                      ? 'text-amber-800 border-amber-300'
                                      : d.availability_status === 'Not Attended'
                                        ? 'text-red-800 border-red-300'
                                        : 'text-emerald-800 border-emerald-300'
                                  }`}
                                >
                                  <option value="Active">Active</option>
                                  <option value="Busy">Busy</option>
                                  <option value="Not Attended">Not Attended</option>
                                </select>
                                <p className="text-[11px] text-slate-500 mt-1">
                                  {d.is_active === 1 ? 'Published' : 'Hidden'} ·{' '}
                                  {d.is_confirmed === 1 ? 'Confirmed' : 'Draft'}
                                </p>
                                {d.is_in_operation === 1 && (
                                  <p className="text-[11px] font-semibold text-rose-700 dark:text-rose-400 mt-0.5">
                                    In Operation · {d.operation_room || 'OT'}
                                  </p>
                                )}
                              </td>
                              <td className="px-5 py-3 text-right space-x-3 whitespace-nowrap">
                                <label
                                  htmlFor={`doc-photo-${d.id}`}
                                  className="text-xs font-medium text-slate-700 hover:underline cursor-pointer"
                                >
                                  Upload Photo
                                  <input
                                    id={`doc-photo-${d.id}`}
                                    type="file"
                                    accept="image/png,image/jpeg,image/webp"
                                    className="sr-only"
                                    onChange={(e) => {
                                      handleDoctorPhotoUpload(d.id, e.target.files?.[0]);
                                      e.target.value = '';
                                    }}
                                  />
                                </label>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDocId(d.id);
                                    setDocForm({
                                      fullName: d.full_name,
                                      qualifications: d.qualifications,
                                      specialization: d.specialization,
                                      department: d.department,
                                      experienceYears: d.experience_years,
                                      consultationFee: d.consultation_fee,
                                      availableDays: d.available_days,
                                      startTime: d.start_time,
                                      endTime: d.end_time,
                                      contactPhone: d.contact_phone || '',
                                      contactEmail: d.contact_email || '',
                                      bio: d.bio || '',
                                      availabilityStatus: d.availability_status || 'Active',
                                      isInOperation: d.is_in_operation === 1,
                                      operationDetails: d.operation_details || '',
                                      operationRoom: d.operation_room || '',
                                      operationStartTime: d.operation_start_time || '',
                                      operationExpectedEnd: d.operation_expected_end || '',
                                      isConfirmed: d.is_confirmed === 1,
                                      isActive: d.is_active === 1,
                                    });
                                    setShowDocForm(true);
                                  }}
                                  className="text-xs font-medium text-sky-700 hover:underline"
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void removeDoctor(d.id)}
                                  className="text-xs font-medium text-red-700 hover:underline"
                                >
                                  Remove
                                </button>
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

          {/* 4. APPOINTMENTS & PATIENT VISITS */}
          {tab === 'appointments' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1 p-1 bg-slate-200/70 rounded-md w-fit">
                  {['all', 'Pending', 'Confirmed', 'Rescheduled', 'Completed', 'Cancelled'].map(
                    (st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setApptFilter(st)}
                        className={`px-3 py-1.5 text-xs font-medium rounded ${
                          apptFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                        }`}
                      >
                        {st === 'all' ? 'All' : st}
                      </button>
                    )
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowVisitForm((v) => !v)}
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Log Patient Visit
                </button>
              </div>

              {showVisitForm && (
                <form
                  onSubmit={submitVisit}
                  className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4"
                >
                  <select
                    required
                    value={visitForm.patientId}
                    onChange={(e) => setVisitForm({ ...visitForm, patientId: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select patient…</option>
                    {patients.map((p) => (
                      <option key={String(p.id)} value={String(p.id)}>
                        {String(p.full_name)} ({String(p.email)})
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={visitForm.doctorId}
                    onChange={(e) => setVisitForm({ ...visitForm, doctorId: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select doctor…</option>
                    {doctors.map((d) => (
                      <option key={d.id} value={String(d.id)}>
                        {d.full_name} ({d.specialization})
                      </option>
                    ))}
                  </select>
                  <select
                    value={visitForm.status}
                    onChange={(e) =>
                      setVisitForm({ ...visitForm, status: e.target.value as AppointmentRow['status'] })
                    }
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="Confirmed">Confirmed</option>
                    <option value="Pending">Pending</option>
                    <option value="Completed">Completed</option>
                    <option value="Rescheduled">Rescheduled</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                  <input
                    type="date"
                    required
                    value={visitForm.appointmentDate}
                    onChange={(e) => setVisitForm({ ...visitForm, appointmentDate: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                  <input
                    type="time"
                    required
                    value={visitForm.appointmentTime}
                    onChange={(e) => setVisitForm({ ...visitForm, appointmentTime: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                  <input
                    placeholder="Reason for visit"
                    value={visitForm.reason}
                    onChange={(e) => setVisitForm({ ...visitForm, reason: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    placeholder="Visit notes / follow-up details"
                    value={visitForm.notes}
                    onChange={(e) => setVisitForm({ ...visitForm, notes: e.target.value })}
                    className="sm:col-span-2 lg:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowVisitForm(false)}
                      className="px-3 py-2 text-xs text-slate-600 border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-md"
                    >
                      Save Visit
                    </button>
                  </div>
                </form>
              )}

              {editingApptId !== null && (
                <form
                  onSubmit={saveEditedVisit}
                  className="bg-white border border-sky-200 rounded-lg p-5 space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Edit Patient Visit #{editingApptId}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setEditingApptId(null)}
                      className="text-xs text-slate-500 hover:text-slate-900"
                    >
                      Close
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="date"
                      required
                      value={editApptForm.appointmentDate}
                      onChange={(e) =>
                        setEditApptForm({ ...editApptForm, appointmentDate: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                    <input
                      type="time"
                      required
                      value={editApptForm.appointmentTime}
                      onChange={(e) =>
                        setEditApptForm({ ...editApptForm, appointmentTime: e.target.value })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                    />
                    <select
                      value={editApptForm.status}
                      onChange={(e) =>
                        setEditApptForm({
                          ...editApptForm,
                          status: e.target.value as AppointmentRow['status'],
                        })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                    >
                      <option value="Pending">Pending</option>
                      <option value="Confirmed">Confirmed</option>
                      <option value="Rescheduled">Rescheduled</option>
                      <option value="Completed">Completed</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      placeholder="Reason for visit"
                      value={editApptForm.reason}
                      onChange={(e) => setEditApptForm({ ...editApptForm, reason: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                    <input
                      placeholder="Clinical / visit notes"
                      value={editApptForm.notes}
                      onChange={(e) => setEditApptForm({ ...editApptForm, notes: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingApptId(null)}
                      className="px-3 py-2 text-xs text-slate-600 border border-slate-300 rounded-md"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-md"
                    >
                      Update Visit Details
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {filteredAppointments.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No appointments or patient visits match this filter.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-5 py-3 font-medium">ID</th>
                          <th className="px-5 py-3 font-medium">Patient</th>
                          <th className="px-5 py-3 font-medium">Doctor</th>
                          <th className="px-5 py-3 font-medium">Date & Time</th>
                          <th className="px-5 py-3 font-medium">Visit Details</th>
                          <th className="px-5 py-3 font-medium">Status</th>
                          <th className="px-5 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {filteredAppointments.map((a) => (
                          <tr key={a.id}>
                            <td className="px-5 py-3 tabular-nums text-slate-500">#{a.id}</td>
                            <td className="px-5 py-3 font-medium text-slate-900">{a.patient_name}</td>
                            <td className="px-5 py-3 text-slate-700">{a.doctor_name}</td>
                            <td className="px-5 py-3 text-xs tabular-nums text-slate-700">
                              {a.appointment_date} · {a.appointment_time}
                              {a.requested_reschedule_date && (
                                <p className="text-amber-700">
                                  Req: {a.requested_reschedule_date} {a.requested_reschedule_time}
                                </p>
                              )}
                            </td>
                            <td className="px-5 py-3 text-xs text-slate-600 max-w-xs">
                              {a.reason && <p className="text-slate-800">{a.reason}</p>}
                              {a.notes && <p className="text-slate-500 mt-0.5">{a.notes}</p>}
                              {!a.reason && !a.notes && <span className="text-slate-400">—</span>}
                            </td>
                            <td className="px-5 py-3 text-xs font-medium text-slate-800">
                              {a.status}
                            </td>
                            <td className="px-5 py-3 text-right space-x-2 whitespace-nowrap text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingApptId(a.id);
                                  setEditApptForm({
                                    appointmentDate: a.appointment_date,
                                    appointmentTime: a.appointment_time,
                                    status: a.status,
                                    reason: a.reason || '',
                                    notes: a.notes || '',
                                  });
                                }}
                                className="font-medium text-sky-700 hover:underline"
                              >
                                Edit Visit
                              </button>
                              {a.status !== 'Confirmed' && a.status !== 'Completed' && a.status !== 'Cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => void updateApptStatus(a.id, 'Confirmed')}
                                  className="font-medium text-sky-700 hover:underline"
                                >
                                  Confirm
                                </button>
                              )}
                              {a.requested_reschedule_date && a.requested_reschedule_time && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    void updateApptStatus(
                                      a.id,
                                      'Rescheduled',
                                      a.requested_reschedule_date!,
                                      a.requested_reschedule_time!
                                    )
                                  }
                                  className="font-medium text-amber-700 hover:underline"
                                >
                                  Approve Reschedule
                                </button>
                              )}
                              {a.status !== 'Completed' && a.status !== 'Cancelled' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => void updateApptStatus(a.id, 'Completed')}
                                    className="font-medium text-slate-800 hover:underline"
                                  >
                                    Complete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void updateApptStatus(a.id, 'Cancelled')}
                                    className="font-medium text-red-700 hover:underline"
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
            </div>
          )}

          {/* 5. ROOMS */}
          {tab === 'rooms' && (
            <div className="space-y-6">
              <form
                onSubmit={addRoom}
                className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Room #</label>
                  <input
                    required
                    value={roomForm.roomNumber}
                    onChange={(e) => setRoomForm({ ...roomForm, roomNumber: e.target.value })}
                    placeholder="e.g., 305"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Type</label>
                  <select
                    value={roomForm.roomType}
                    onChange={(e) => setRoomForm({ ...roomForm, roomType: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option>General Ward</option>
                    <option>Semi-Private</option>
                    <option>Private Room</option>
                    <option>ICU</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Floor</label>
                  <input
                    required
                    value={roomForm.floor}
                    onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Rate (INR/day)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={roomForm.dailyRate}
                    onChange={(e) => setRoomForm({ ...roomForm, dailyRate: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Notes</label>
                  <input
                    value={roomForm.notes}
                    onChange={(e) => setRoomForm({ ...roomForm, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                >
                  {editingRoomId ? 'Save Room Update' : 'Add Room'}
                </button>
              </form>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                {rooms.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500 dark:text-slate-400">
                    No room numbers are pre-loaded. Use the form above to add and manage your hospital rooms, floors, and daily rates.
                  </p>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        <th className="px-5 py-3 font-medium">Room</th>
                        <th className="px-5 py-3 font-medium">Type</th>
                        <th className="px-5 py-3 font-medium">Floor</th>
                        <th className="px-5 py-3 font-medium text-right">Daily Rate</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rooms.map((r) => (
                        <tr key={r.id}>
                          <td className="px-5 py-3 font-medium tabular-nums">Room {r.room_number}</td>
                          <td className="px-5 py-3 text-slate-700 dark:text-slate-300">{r.room_type}</td>
                          <td className="px-5 py-3 tabular-nums text-slate-600 dark:text-slate-400">Floor {r.floor}</td>
                          <td className="px-5 py-3 text-right tabular-nums text-slate-900 dark:text-white">
                            {formatINR(r.daily_rate)}
                          </td>
                          <td className="px-5 py-3">
                            <span className={`inline-block px-2.5 py-0.5 text-xs font-semibold rounded-md border ${
                              r.status === 'Available'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700'
                                : r.status === 'Occupied'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700'
                                  : 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-700'
                            }`}>
                              {r.status}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right space-x-2 text-xs whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRoomId(r.id);
                                setRoomForm({
                                  roomNumber: r.room_number,
                                  roomType: r.room_type,
                                  floor: r.floor,
                                  dailyRate: r.daily_rate,
                                  status: r.status,
                                  notes: r.notes || '',
                                });
                              }}
                              className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                            >
                              Edit
                            </button>
                            {r.status !== 'Occupied' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void updateRoomStatus(r, 'Available')}
                                  className="text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                                >
                                  Available
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void updateRoomStatus(r, 'Maintenance')}
                                  className="text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                                >
                                  Maintenance
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void deleteRoom(r)}
                                  className="text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                                >
                                  Delete
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* 6. ADMISSIONS */}
          {tab === 'admissions' && (
            <div className="space-y-6">
              <form
                onSubmit={submitAdmission}
                className="bg-white border border-slate-200 rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end"
              >
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Patient</label>
                  <select
                    required
                    value={admForm.patientId}
                    onChange={(e) => setAdmForm({ ...admForm, patientId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select patient</option>
                    {patients.map((p) => (
                      <option key={String(p.id)} value={String(p.id)}>
                        {String(p.full_name)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Available room</label>
                  <select
                    required
                    value={admForm.roomId}
                    onChange={(e) => setAdmForm({ ...admForm, roomId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select room</option>
                    {availableRooms.map((r) => (
                      <option key={r.id} value={String(r.id)}>
                        Room {r.room_number} ({r.room_type})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Admission date</label>
                  <input
                    type="date"
                    required
                    value={admForm.admittedAt}
                    onChange={(e) => setAdmForm({ ...admForm, admittedAt: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Reason</label>
                  <input
                    value={admForm.reason}
                    onChange={(e) => setAdmForm({ ...admForm, reason: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                >
                  Allocate Room
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {admissions.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No admission records yet.</p>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-3 font-medium">Patient</th>
                        <th className="px-5 py-3 font-medium">Room</th>
                        <th className="px-5 py-3 font-medium">Admitted</th>
                        <th className="px-5 py-3 font-medium">Discharged</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {admissions.map((a) => (
                        <tr key={a.id}>
                          <td className="px-5 py-3 font-medium text-slate-900">{a.patient_name}</td>
                          <td className="px-5 py-3 tabular-nums text-slate-700">
                            Room {a.room_number} · {a.room_type}
                          </td>
                          <td className="px-5 py-3 tabular-nums text-slate-700">{a.admitted_at}</td>
                          <td className="px-5 py-3 tabular-nums text-slate-700">
                            {a.discharged_at || '—'}
                          </td>
                          <td className="px-5 py-3">
                            <span className={`inline-block px-2.5 py-0.5 text-xs font-semibold rounded-md border ${
                              a.status === 'Active'
                                ? 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-200 dark:border-blue-700'
                                : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-700'
                            }`}>
                              {a.status}
                            </span>
                          </td>
                          <td className="px-5 py-3 text-right">
                            {a.status === 'Active' && (
                              <button
                                type="button"
                                onClick={() => void dischargePatient(a.id)}
                                className="text-xs font-medium text-sky-700 hover:underline"
                              >
                                Discharge & Release Room
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* 8. OPERATIONS */}
          {tab === 'operations' && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Surgical Operations & Procedures
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {operations.filter((o) => o.status === 'In Progress').length} In Progress ·{' '}
                    {operations.filter((o) => o.status === 'Scheduled').length} Scheduled ·{' '}
                    {operations.filter((o) => o.status === 'Completed').length} Completed
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOpForm((prev) => !prev)}
                  className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  {showOpForm ? 'Cancel' : 'Schedule Operation'}
                </button>
              </div>

              {showOpForm && (
                <form
                  onSubmit={submitOperation}
                  className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
                >
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Record New Operation
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    <select
                      required
                      value={opForm.patientId}
                      onChange={(e) => setOpForm({ ...opForm, patientId: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      aria-label="Select patient"
                    >
                      <option value="">Select Patient</option>
                      {patients.map((p) => (
                        <option key={String(p.id)} value={String(p.id)}>
                          {String(p.full_name)} ({String(p.email)})
                        </option>
                      ))}
                    </select>

                    <select
                      required
                      value={opForm.doctorId}
                      onChange={(e) => setOpForm({ ...opForm, doctorId: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      aria-label="Select surgeon"
                    >
                      <option value="">Select Surgeon / Doctor</option>
                      {doctors.map((d) => (
                        <option key={d.id} value={String(d.id)}>
                          {d.full_name} — {d.specialization}
                        </option>
                      ))}
                    </select>

                    <input
                      required
                      type="text"
                      placeholder="Procedure Name (e.g., Appendectomy)"
                      value={opForm.procedureName}
                      onChange={(e) => setOpForm({ ...opForm, procedureName: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />

                    <input
                      required
                      type="text"
                      placeholder="Operating Room (e.g., OT-1)"
                      value={opForm.operatingRoom}
                      onChange={(e) => setOpForm({ ...opForm, operatingRoom: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />

                    <input
                      required
                      type="date"
                      value={opForm.scheduledDate}
                      onChange={(e) => setOpForm({ ...opForm, scheduledDate: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      aria-label="Scheduled date"
                    />

                    <input
                      required
                      type="time"
                      value={opForm.scheduledTime}
                      onChange={(e) => setOpForm({ ...opForm, scheduledTime: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      aria-label="Scheduled time"
                    />

                    <select
                      value={opForm.status}
                      onChange={(e) =>
                        setOpForm({ ...opForm, status: e.target.value as OperationStatus })
                      }
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      aria-label="Operation status"
                    >
                      <option value="Scheduled">Scheduled</option>
                      <option value="In Progress">In Progress</option>
                      <option value="Completed">Completed</option>
                      <option value="Cancelled">Cancelled</option>
                    </select>

                    <input
                      type="text"
                      placeholder="Optional surgical notes"
                      value={opForm.notes}
                      onChange={(e) => setOpForm({ ...opForm, notes: e.target.value })}
                      className="px-3 py-2 text-sm border border-slate-300 rounded-md sm:col-span-2"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                    >
                      Save Operation
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {operations.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">
                    No operations recorded yet. Click Schedule Operation to start tracking live procedures.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                        <tr>
                          <th className="px-6 py-3 font-medium">ID</th>
                          <th className="px-6 py-3 font-medium">Procedure</th>
                          <th className="px-6 py-3 font-medium">Patient</th>
                          <th className="px-6 py-3 font-medium">Doctor</th>
                          <th className="px-6 py-3 font-medium">OT</th>
                          <th className="px-6 py-3 font-medium">Date & Time</th>
                          <th className="px-6 py-3 font-medium">Status</th>
                          <th className="px-6 py-3 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {operations.map((op) => (
                          <tr key={op.id}>
                            <td className="px-6 py-3 tabular-nums text-slate-500">#{op.id}</td>
                            <td className="px-6 py-3">
                              <p className="font-medium text-slate-900">{op.procedure_name}</p>
                              {op.notes && <p className="text-xs text-slate-500">{op.notes}</p>}
                            </td>
                            <td className="px-6 py-3 text-slate-700">{op.patient_name}</td>
                            <td className="px-6 py-3 text-slate-700">{op.doctor_name}</td>
                            <td className="px-6 py-3 text-slate-700 tabular-nums">{op.operating_room}</td>
                            <td className="px-6 py-3 text-slate-700 tabular-nums whitespace-nowrap">
                              {op.scheduled_date} · {op.scheduled_time}
                            </td>
                            <td className="px-6 py-3">
                              <select
                                aria-label={`Status for operation ${op.id}`}
                                value={op.status}
                                onChange={(e) =>
                                  void updateOperationStatus(
                                    op.id,
                                    e.target.value as OperationStatus
                                  )
                                }
                                className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                              >
                                <option value="Scheduled">Scheduled</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                              </select>
                            </td>
                            <td className="px-6 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => void removeOperation(op.id)}
                                className="text-xs font-medium text-red-700 hover:underline"
                              >
                                Remove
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
          )}

          {/* 9. BILLING */}
          {tab === 'billing' && (
            <div className="space-y-6">
              <form onSubmit={createBill} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Generate Itemized Bill (INR)
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <select
                    required
                    value={billPatientId}
                    onChange={(e) => setBillPatientId(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  >
                    <option value="">Select patient…</option>
                    {patients.map((p) => (
                      <option key={String(p.id)} value={String(p.id)}>
                        {String(p.full_name)} ({String(p.email)})
                      </option>
                    ))}
                  </select>
                  <input
                    type="date"
                    title="Payment due date"
                    value={billDueDate}
                    onChange={(e) => setBillDueDate(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 tabular-nums"
                  />
                  <input
                    placeholder="Invoice notes (optional)"
                    value={billNotes}
                    onChange={(e) => setBillNotes(e.target.value)}
                    className="px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  />
                </div>

                <div className="space-y-2">
                  {billItems.map((item, idx) => (
                    <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <input
                        required
                        placeholder="Line item description"
                        value={item.description}
                        onChange={(e) =>
                          setBillItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, description: e.target.value } : row))
                          )
                        }
                        className="sm:col-span-5 px-3 py-2 text-sm border border-slate-300 rounded-md"
                      />
                      <select
                        value={item.category}
                        onChange={(e) =>
                          setBillItems((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, category: e.target.value as 'consultation' | 'room' | 'service' }
                                : row
                            )
                          )
                        }
                        className="sm:col-span-3 px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                      >
                        <option value="consultation">Consultation</option>
                        <option value="room">Room</option>
                        <option value="service">Service</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        required
                        value={item.quantity}
                        onChange={(e) =>
                          setBillItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, quantity: Number(e.target.value) } : row))
                          )
                        }
                        className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      />
                      <input
                        type="number"
                        min={0}
                        required
                        value={item.unitPrice}
                        onChange={(e) =>
                          setBillItems((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, unitPrice: Number(e.target.value) } : row))
                          )
                        }
                        className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() =>
                      setBillItems((prev) => [
                        ...prev,
                        { description: '', category: 'service', quantity: 1, unitPrice: 500 },
                      ])
                    }
                    className="text-xs font-medium text-sky-700 hover:underline"
                  >
                    + Add Line Item
                  </button>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
                  >
                    Create Bill
                  </button>
                </div>
              </form>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {bills.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No bills generated yet.</p>
                ) : (
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-3 font-medium">Bill #</th>
                        <th className="px-5 py-3 font-medium">Patient</th>
                        <th className="px-5 py-3 font-medium">Date</th>
                        <th className="px-5 py-3 font-medium text-right">Total</th>
                        <th className="px-5 py-3 font-medium">Status</th>
                        <th className="px-5 py-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {bills.map((b) => {
                        const todayStr = new Date().toISOString().slice(0, 10);
                        const effDue = b.grace_until || b.due_date;
                        const isOverdue = b.payment_status === 'Pending' && Boolean(effDue && effDue < todayStr);
                        return (
                          <tr key={b.id}>
                            <td className="px-5 py-3 font-mono text-xs">{b.bill_number}</td>
                            <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{b.patient_name}</td>
                            <td className="px-5 py-3 tabular-nums text-xs text-slate-600 dark:text-slate-300">
                              <div>Issued: {b.bill_date}</div>
                              {b.due_date && (
                                <div className={isOverdue ? 'text-red-700 dark:text-red-400 font-semibold' : ''}>
                                  Due: {b.due_date}
                                </div>
                              )}
                              {b.grace_until && (
                                <div className="text-blue-700 dark:text-blue-400 font-medium">
                                  Grace: {b.grace_until}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right font-semibold tabular-nums">
                              {formatINR(b.total_amount)}
                            </td>
                            <td className="px-5 py-3 text-xs">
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
                                <div className="text-slate-500 dark:text-slate-400 uppercase mt-0.5">
                                  {b.payment_method}{b.payment_reference ? ` · ${b.payment_reference}` : ''}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3 text-right space-x-2 text-xs whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => setPrintBill(b)}
                                className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                              >
                                Print
                              </button>
                              {b.payment_status === 'Pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setGraceBillModal(b);
                                      setGraceUntil(b.grace_until || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
                                      setGraceReason(b.grace_reason || '');
                                    }}
                                    className="text-amber-700 dark:text-amber-400 hover:underline font-medium cursor-pointer"
                                  >
                                    Grace Time
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPayBillModal(b)}
                                    className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium cursor-pointer"
                                  >
                                    Mark Paid (Cash/UPI)
                                  </button>
                                </>
                              )}
                              {b.payment_status === 'Paid' && (
                                <button
                                  type="button"
                                  onClick={() => void refundBill(b.id)}
                                  className="text-red-700 dark:text-red-400 hover:underline font-medium cursor-pointer"
                                >
                                  Refund
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* 9. EMAIL NOTIFICATIONS */}
          {tab === 'notifications' && (
            <div className="space-y-6">
              <div className="p-4 rounded-lg border border-slate-200 bg-white text-sm text-slate-700">
                {smtpConfigured
                  ? 'SMTP is configured. Outbound emails are dispatched through your configured SMTP relay.'
                  : 'Demo / Simulation Mode: SMTP credentials are not configured in environment variables. Notification events are logged below and are never sent to external inboxes.'}
              </div>

              <form onSubmit={sendManualNotification} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Log / Send Patient Notification
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <select
                    required
                    value={manualNotif.patientId}
                    onChange={(e) => setManualNotif({ ...manualNotif, patientId: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                  >
                    <option value="">Select patient…</option>
                    {patients.map((p) => (
                      <option key={String(p.id)} value={String(p.id)}>
                        {String(p.full_name)} ({String(p.email)})
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Subject"
                    value={manualNotif.subject}
                    onChange={(e) => setManualNotif({ ...manualNotif, subject: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <input
                  required
                  placeholder="Minimal privacy-safe message body"
                  value={manualNotif.message}
                  onChange={(e) => setManualNotif({ ...manualNotif, message: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-600 rounded-md"
                >
                  Dispatch Notification
                </button>
              </form>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                {notifications.length === 0 ? (
                  <p className="p-6 text-sm text-slate-500">No notification events yet.</p>
                ) : (
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Recipient</th>
                        <th className="px-5 py-2.5 font-medium">Event</th>
                        <th className="px-5 py-2.5 font-medium">Subject</th>
                        <th className="px-5 py-2.5 font-medium">Delivery</th>
                        <th className="px-5 py-2.5 font-medium">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {notifications.map((n) => (
                        <tr key={String(n.id)}>
                          <td className="px-5 py-2.5 text-slate-700">{String(n.recipient_email)}</td>
                          <td className="px-5 py-2.5 text-slate-500">{String(n.event_type)}</td>
                          <td className="px-5 py-2.5 font-medium text-slate-900">{String(n.subject)}</td>
                          <td className="px-5 py-2.5 text-slate-700">{String(n.delivery_mode)}</td>
                          <td className="px-5 py-2.5 tabular-nums text-slate-500">
                            {String(n.created_at).slice(0, 16)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {/* 10. AI ASSISTANT */}
          {tab === 'assistant' && (
            <AiAssistantPanel role="admin" onActionCompleted={() => void loadAll()} />
          )}

          {/* 11. REPORTS */}
          {tab === 'reports' && reports && (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-3">
                {(['appointments', 'bills', 'rooms'] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() =>
                      void downloadProtectedFile(
                        `/api/admin/reports/export/${type}`,
                        `hospital-${type}-report.csv`
                      ).catch((err) =>
                        flash('err', err instanceof Error ? err.message : 'CSV export failed.')
                      )
                    }
                    className="px-4 py-2 text-xs font-medium bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-2 capitalize cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Export {type} CSV
                  </button>
                ))}
              </div>

              {/* Add / Import CSV Reports */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-5 space-y-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Add / Import CSV Report
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Upload a .csv file or paste CSV rows to store custom hospital reports securely in the database.
                  </p>
                </div>
                <form onSubmit={submitCsvReport} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      required
                      placeholder="Report name (e.g. Monthly OPD Summary)"
                      value={csvForm.reportName}
                      onChange={(e) => setCsvForm({ ...csvForm, reportName: e.target.value })}
                      className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                    />
                    <select
                      value={csvForm.category}
                      onChange={(e) => setCsvForm({ ...csvForm, category: e.target.value })}
                      className="px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                    >
                      <option>General</option>
                      <option>Appointments</option>
                      <option>Billing</option>
                      <option>Rooms</option>
                      <option>Operations</option>
                    </select>
                    <label className="px-3 py-2 text-xs font-medium text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 rounded-md cursor-pointer text-center hover:bg-blue-100">
                      {csvForm.fileName ? `Selected: ${csvForm.fileName}` : 'Choose .csv File'}
                      <input
                        type="file"
                        accept=".csv,text/csv"
                        className="sr-only"
                        onChange={(e) => {
                          handleCsvFileSelect(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                  <textarea
                    rows={3}
                    placeholder="Or paste CSV content directly (first row = headers)…"
                    value={csvForm.csvText}
                    onChange={(e) => setCsvForm({ ...csvForm, csvText: e.target.value })}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Save CSV Report
                    </button>
                  </div>
                </form>

                {uploadedReports.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-700 overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-medium">Report Name</th>
                          <th className="px-3 py-2 font-medium">Category</th>
                          <th className="px-3 py-2 font-medium text-right">Rows</th>
                          <th className="px-3 py-2 font-medium">Uploaded</th>
                          <th className="px-3 py-2 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {uploadedReports.map((rep) => (
                          <tr key={rep.id}>
                            <td className="px-3 py-2 font-medium">{rep.report_name}</td>
                            <td className="px-3 py-2">{rep.category}</td>
                            <td className="px-3 py-2 text-right tabular-nums">{rep.row_count}</td>
                            <td className="px-3 py-2 tabular-nums">{rep.uploaded_at.slice(0, 16)}</td>
                            <td className="px-3 py-2 text-right space-x-2 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  void downloadProtectedFile(
                                    `/api/admin/reports/csv-uploads/${rep.id}/download`,
                                    rep.file_name || `${rep.report_name}.csv`
                                  ).catch((err) =>
                                    flash('err', err instanceof Error ? err.message : 'Download failed.')
                                  )
                                }
                                className="text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                              >
                                Download
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteCsvReport(rep.id)}
                                className="text-red-700 dark:text-red-400 hover:underline font-medium cursor-pointer"
                              >
                                Delete
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-6">
                <div className="bg-white border border-slate-200 rounded-lg p-5">
                  <h2 className="font-display text-sm font-semibold text-slate-900 mb-4">
                    Appointments by Doctor
                  </h2>
                  <HospitalChart
                    type="bar"
                    labels={reports.doctorStats.map((d) => d.full_name.replace(/^Dr\.\s*/, ''))}
                    datasets={[
                      {
                        label: 'Appointments',
                        data: reports.doctorStats.map((d) => d.appointments),
                        backgroundColor: '#0284c7',
                      },
                    ]}
                    ariaLabel="Appointments per doctor bar chart"
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg p-5">
                <h2 className="font-display text-sm font-semibold text-slate-900 mb-3">
                  Billing Summary (INR)
                </h2>
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Payment Status</th>
                      <th className="px-4 py-2.5 font-medium text-right">Bills</th>
                      <th className="px-4 py-2.5 font-medium text-right">Total Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reports.billingSummary.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-4 text-xs text-slate-500">
                          No billing data yet.
                        </td>
                      </tr>
                    ) : (
                      reports.billingSummary.map((row) => (
                        <tr key={row.payment_status}>
                          <td className="px-4 py-2.5 font-medium">{row.payment_status}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums">{row.count}</td>
                          <td className="px-4 py-2.5 text-right tabular-nums font-medium">
                            {formatINR(row.total)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 12. SETTINGS */}
          {tab === 'settings' && (
            <>
            <form
              onSubmit={saveSettings}
              className="bg-white border border-slate-200 rounded-lg p-6 max-w-2xl space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-slate-900">
                Hospital Organization Settings
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Hospital name</label>
                  <input
                    required
                    value={settingsForm.hospitalName}
                    onChange={(e) => setSettingsForm({ ...settingsForm, hospitalName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Hospital Official Email (Private — Admin Only)
                  </label>
                  <input
                    type="email"
                    required
                    value={settingsForm.officialEmail}
                    onChange={(e) => setSettingsForm({ ...settingsForm, officialEmail: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  />
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                    Hidden from patients and public pages. Only the hospital administrator can view or edit website settings.
                  </p>
                </div>
                <div>
                  <label className="block text-xs text-slate-600 dark:text-slate-300 mb-1">
                    Hospital UPI ID (for QR Scanner & Bill/Plan Payments)
                  </label>
                  <input
                    required
                    value={settingsForm.upiId}
                    onChange={(e) => setSettingsForm({ ...settingsForm, upiId: e.target.value })}
                    placeholder="royalshospital@upi"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-600 mb-1">Tagline</label>
                  <input
                    value={settingsForm.tagline}
                    onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Hospital address (optional)</label>
                  <input
                    value={settingsForm.address}
                    onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                    placeholder="Add full street address"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">City & PIN (optional)</label>
                  <input
                    value={settingsForm.city}
                    onChange={(e) => setSettingsForm({ ...settingsForm, city: e.target.value })}
                    placeholder="City, State PIN"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Mobile number</label>
                  <input
                    required
                    value={settingsForm.phone}
                    onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Reception number</label>
                  <input
                    value={settingsForm.receptionPhone}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, receptionPhone: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-600 mb-1">Emergency number</label>
                  <input
                    required
                    value={settingsForm.emergencyPhone}
                    onChange={(e) => setSettingsForm({ ...settingsForm, emergencyPhone: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-600 mb-1">Consultation hours</label>
                  <input
                    required
                    value={settingsForm.consultationHours}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, consultationHours: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="px-5 py-2 text-sm font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md"
              >
                Save Settings
              </button>
            </form>
            {dbHealth && (
              <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 mt-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-base font-semibold text-slate-900">
                      Database Integrity & Backup
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      Integrity: {dbHealth.integrityCheck} · Foreign key issues:{' '}
                      {dbHealth.foreignKeyViolations} · Schema v{dbHealth.schemaVersion} ·{' '}
                      {dbHealth.journalMode.toUpperCase()} mode ·{' '}
                      {(dbHealth.dbSizeBytes / 1024).toFixed(1)} KB
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void cleanupDatabase()}
                      className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md"
                    >
                      Clean Expired Tokens ({dbHealth.expiredSessions + dbHealth.expiredTokens})
                    </button>
                    <button
                      type="button"
                      onClick={() => void exportDatabaseBackup()}
                      className="px-3.5 py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5"
                    >
                      <Download className="w-3.5 h-3.5" aria-hidden="true" />
                      Download Backup (JSON)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                  {Object.entries(dbHealth.tableCounts).map(([table, count]) => (
                    <div
                      key={table}
                      className="px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-md"
                    >
                      <p className="text-[11px] uppercase tracking-wide text-slate-500">
                        {table.replace(/_/g, ' ')}
                      </p>
                      <p className="text-lg font-bold text-slate-900 tabular-nums">{count}</p>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-slate-500">
                  Backups exclude password hashes, active login sessions, and reset tokens for security. Cleaning expired tokens never deletes patient, doctor, appointment, or operation records.
                </p>
              </div>
            )}
            </>
          )}

          {/* 13. ADMIN PROFILE & AUDIT LOGS */}
          {tab === 'profile' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <form
                  onSubmit={saveAdminProfile}
                  className="bg-white border border-slate-200 rounded-lg p-6 space-y-4"
                >
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Administrator Profile
                  </h2>
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-full overflow-hidden bg-slate-200 flex items-center justify-center shrink-0">
                      {user.avatarPath ? (
                        <img src={user.avatarPath} alt={user.fullName} className="w-full h-full object-cover" />
                      ) : (
                        <span className="font-display text-base font-semibold text-slate-600">AD</span>
                      )}
                    </div>
                    <label
                      htmlFor="admin-avatar"
                      className="px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 rounded-md cursor-pointer hover:bg-sky-50"
                    >
                      Change Photo
                      <input
                        id="admin-avatar"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={(e) => handleAvatarUpload(e.target.files?.[0])}
                      />
                    </label>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Permanent admin email</label>
                    <p className="text-sm text-slate-800">{user.email}</p>
                    <p className="text-xs text-slate-500 mt-1">
                      This email is permanently reserved for the administrator account only and cannot be used for patient registration. Sign back in anytime at /admin/login.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-700 mb-1">Full name</label>
                    <input
                      required
                      value={profileForm.fullName}
                      onChange={(e) => setProfileForm({ ...profileForm, fullName: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-700 mb-1">Mobile</label>
                    <input
                      value={profileForm.mobile}
                      onChange={(e) => setProfileForm({ ...profileForm, mobile: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-sky-600 rounded-md"
                  >
                    Save Profile
                  </button>
                </form>

                <form
                  onSubmit={changeAdminPassword}
                  className="bg-white border border-slate-200 rounded-lg p-6 space-y-4 h-fit"
                >
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    Change Administrator Password
                  </h2>
                  <input
                    type="password"
                    required
                    placeholder="Current password"
                    value={curPwd}
                    onChange={(e) => setCurPwd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <input
                    type="password"
                    required
                    placeholder="New password (min 8, upper, lower, digit)"
                    value={newPwd}
                    onChange={(e) => setNewPwd(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md"
                  >
                    Update Password
                  </button>
                </form>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3 border-b border-slate-200">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Recent Administrative Audit Log
                  </h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-2.5 font-medium">Time</th>
                        <th className="px-5 py-2.5 font-medium">Actor</th>
                        <th className="px-5 py-2.5 font-medium">Action</th>
                        <th className="px-5 py-2.5 font-medium">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {auditLogs.slice(0, 20).map((log) => (
                        <tr key={String(log.id)}>
                          <td className="px-5 py-2.5 tabular-nums text-slate-500">
                            {String(log.created_at).slice(0, 16)}
                          </td>
                          <td className="px-5 py-2.5 text-slate-700">{String(log.actor_role)}</td>
                          <td className="px-5 py-2.5 font-medium text-slate-900">{String(log.action)}</td>
                          <td className="px-5 py-2.5 text-slate-600">{String(log.details)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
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

      {payBillModal && (
        <BillPaymentModal
          bill={payBillModal}
          hospitalName={settings.hospitalName}
          hospitalUpiId={settingsForm.upiId || settings.upiId || 'royalshospital@upi'}
          mode="admin"
          onClose={() => setPayBillModal(null)}
          onConfirm={(payload) => markBillPaid(payBillModal.id, payload)}
        />
      )}

      {graceBillModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="grace-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={submitGracePeriod}
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-6 space-y-4 shadow-xl"
          >
            <div>
              <h2 id="grace-modal-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Grant Extra Payment Grace Time
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {graceBillModal.bill_number} · {graceBillModal.patient_name} · {formatINR(graceBillModal.total_amount)}
              </p>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Extended Grace Until Date
              </label>
              <input
                type="date"
                required
                value={graceUntil}
                onChange={(e) => setGraceUntil(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 tabular-nums"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Reason / Note for Patient
              </label>
              <textarea
                rows={2}
                value={graceReason}
                onChange={(e) => setGraceReason(e.target.value)}
                placeholder="e.g. Approved 7-day extension as requested by family"
                className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setGraceBillModal(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
              >
                Save Grace Period
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
