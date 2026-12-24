export type Role = 'admin' | 'patient';

export interface AuthUser {
  id: number;
  role: Role;
  email: string;
  fullName: string;
  emailVerified: boolean;
  avatarPath: string | null;
  approvalStatus?: 'Pending' | 'Confirmed';
  assignedDoctorId?: number | null;
  detailsVerified?: boolean;
}

export interface HospitalSettings {
  hospitalName: string;
  tagline: string;
  address: string;
  city: string;
  phone: string;
  receptionPhone: string;
  emergencyPhone: string;
  officialEmail: string;
  upiId?: string;
  consultationHours: string;
  logoPath: string | null;
  smtpConfigured: boolean;
  razorpayConfigured: boolean;
}

export type DoctorAvailabilityStatus = 'Active' | 'Busy' | 'Not Attended';

export interface Doctor {
  id: number;
  full_name: string;
  qualifications: string;
  specialization: string;
  department: string;
  experience_years: number;
  consultation_fee: number;
  available_days: string;
  start_time: string;
  end_time: string;
  contact_phone?: string;
  contact_email?: string;
  bio: string;
  avatar_path: string | null;
  availability_status: DoctorAvailabilityStatus;
  is_in_operation?: number;
  operation_details?: string;
  operation_room?: string;
  operation_start_time?: string;
  operation_expected_end?: string;
  is_confirmed?: number;
  is_active?: number;
}

export interface SubscriptionPlan {
  id: number;
  code: 'free' | 'plus' | 'premium';
  name: string;
  monthlyPrice: number;
  description: string;
  features: string[];
}

export interface AppointmentRow {
  id: number;
  patient_id: number;
  doctor_id: number;
  appointment_date: string;
  appointment_time: string;
  reason: string;
  notes: string;
  status: 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled' | 'Rescheduled';
  requested_reschedule_date: string | null;
  requested_reschedule_time: string | null;
  patient_name?: string;
  patient_email?: string;
  doctor_name?: string;
  specialization?: string;
  consultation_fee?: number;
}

export interface RoomRow {
  id: number;
  room_number: string;
  room_type: string;
  floor: string;
  daily_rate: number;
  status: 'Available' | 'Occupied' | 'Maintenance';
  notes: string;
  is_active: number;
}

export interface AdmissionRow {
  id: number;
  patient_id: number;
  room_id: number;
  admitted_at: string;
  discharged_at: string | null;
  reason: string;
  status: 'Active' | 'Discharged';
  patient_name?: string;
  patient_email?: string;
  room_number?: string;
  room_type?: string;
  floor?: string;
  daily_rate?: number;
  discharge_condition?: string;
  discharge_notes?: string;
  follow_up_date?: string | null;
  attending_doctor_id?: number | null;
  attending_doctor_name?: string | null;
}

export interface BillItemRow {
  id: number;
  description: string;
  category: 'consultation' | 'room' | 'service';
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface PaymentRow {
  id: number;
  amount: number;
  method: string;
  reference_id: string;
  status: string;
  is_demo: number;
  paid_at: string;
}

export interface BillRow {
  id: number;
  bill_number: string;
  patient_id: number;
  bill_date: string;
  due_date?: string | null;
  grace_until?: string | null;
  grace_reason?: string | null;
  payment_method?: string | null;
  payment_reference?: string | null;
  upi_id?: string | null;
  paid_at?: string | null;
  consultation_amount: number;
  room_amount: number;
  other_amount: number;
  total_amount: number;
  payment_status: 'Pending' | 'Paid' | 'Failed' | 'Refunded';
  is_finalized: number;
  notes: string;
  patient_name?: string;
  patient_email?: string;
  items: BillItemRow[];
  payments: PaymentRow[];
}

export interface UploadedReportRow {
  id: number;
  report_name: string;
  file_name: string;
  category: string;
  row_count: number;
  notes: string;
  headers?: string[];
  uploaded_at: string;
}

export type OperationStatus = 'Scheduled' | 'In Progress' | 'Completed' | 'Cancelled';

export interface OperationRow {
  id: number;
  patient_id: number;
  doctor_id: number;
  procedure_name: string;
  operating_room: string;
  scheduled_date: string;
  scheduled_time: string;
  status: OperationStatus;
  notes: string;
  patient_name?: string;
  doctor_name?: string;
  specialization?: string;
}

export interface HospitalAnalytics {
  summary: {
    totalBookedAppointments: number;
    uniquePatientsBooked: number;
    pendingAppointments: number;
    confirmedAppointments: number;
    rescheduledAppointments: number;
    completedAppointments: number;
    cancelledAppointments: number;
    completionRate: number;
    cancellationRate: number;
    todayBooked: number;
    todayCompleted: number;
    totalOperations: number;
    operationsScheduled: number;
    operationsInProgress: number;
    operationsCompleted: number;
    operationsCancelled: number;
    totalPatients: number;
    activePatients: number;
    verifiedPatients: number;
    activeInpatients: number;
    dischargedPatients: number;
    totalDoctors: number;
    doctorsActive: number;
    doctorsBusy: number;
    doctorsNotAttended: number;
    availableRooms: number;
    occupiedRooms: number;
    maintenanceRooms: number;
    roomUtilizationPct: number;
    paidRevenue: number;
    pendingRevenue: number;
    refundedRevenue: number;
    activePaidSubscriptions: number;
  };
  dailyAppointments14d: Array<{ date: string; booked: number; completed: number }>;
  appointmentsByStatus: Array<{ status: string; count: number }>;
  operationsByStatus: Array<{ status: string; count: number }>;
  doctorWorkload: Array<{
    id: number;
    full_name: string;
    specialization: string;
    availability_status: DoctorAvailabilityStatus;
    total_booked: number;
    completed: number;
    pending: number;
    operations_count: number;
  }>;
  subscriptionStats: Array<{ plan_name: string; count: number }>;
  activeOperations: OperationRow[];
  recentActivity: Array<{
    id: number;
    actor_role: string;
    action: string;
    entity_type: string;
    details: string;
    created_at: string;
  }>;
}

export interface PublicHospitalAnalytics {
  summary: {
    totalBookedAppointments: number;
    completedAppointments: number;
    pendingAppointments: number;
    confirmedAppointments: number;
    rescheduledAppointments: number;
    cancelledAppointments: number;
    completionRate: number;
    cancellationRate: number;
    todayBooked: number;
    todayCompleted: number;
    totalOperations: number;
    operationsScheduled: number;
    operationsInProgress: number;
    operationsCompleted: number;
    operationsCancelled: number;
    totalDoctors: number;
    doctorsActive: number;
    doctorsBusy: number;
    doctorsNotAttended: number;
    totalRooms: number;
    availableRooms: number;
    occupiedRooms: number;
    maintenanceRooms: number;
    roomUtilizationPct: number;
  };
  dailyAppointments14d: Array<{ date: string; booked: number; completed: number }>;
  appointmentsByStatus: Array<{ status: string; count: number }>;
  operationsByStatus: Array<{ status: string; count: number }>;
  updatedAt: string;
}

export interface DatabaseHealth {
  integrityCheck: string;
  foreignKeyViolations: number;
  schemaVersion: number;
  journalMode: string;
  dbSizeBytes: number;
  expiredSessions: number;
  expiredTokens: number;
  tableCounts: Record<string, number>;
}

export type StaffShift = 'Morning' | 'Evening' | 'Night' | 'Rotating';
export type StaffStatus = 'Active' | 'On Leave' | 'Inactive';

export interface StaffRow {
  id: number;
  full_name: string;
  role: string;
  department: string;
  shift: StaffShift;
  phone: string;
  email: string;
  status: StaffStatus;
  joined_date: string;
  notes: string;
}

export type QueuePriority = 'Normal' | 'Senior Citizen' | 'Urgent';
export type QueueStatus = 'Waiting' | 'Called' | 'In Consultation' | 'Completed' | 'Skipped';

export interface QueueTokenRow {
  id: number;
  token_number: string;
  queue_date: string;
  patient_id: number | null;
  visitor_name: string;
  doctor_id: number | null;
  department: string;
  priority: QueuePriority;
  status: QueueStatus;
  notes: string;
  called_at: string | null;
  completed_at: string | null;
  patient_name?: string | null;
  doctor_name?: string | null;
}

export type FeedbackStatus = 'Published' | 'Hidden';

export interface FeedbackRow {
  id: number;
  patient_id: number | null;
  reviewer_name: string;
  doctor_id: number | null;
  category: string;
  rating: number;
  comment: string;
  admin_reply: string;
  status: FeedbackStatus;
  created_at: string;
  doctor_name?: string | null;
}

export type TicketPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type TicketStatus = 'Open' | 'In Progress' | 'Resolved' | 'Closed';

export interface SupportTicketRow {
  id: number;
  patient_id: number | null;
  contact_name: string;
  contact_email: string;
  subject: string;
  category: string;
  priority: TicketPriority;
  description: string;
  status: TicketStatus;
  admin_response: string;
  created_at: string;
  updated_at: string;
}

export interface PatientReportRow {
  id: number;
  full_name: string;
  email: string;
  mobile: string;
  gender: string;
  email_verified: number;
  created_at: string;
  total_appointments: number;
  completed_appointments: number;
  operations_count: number;
  admissions_count: number;
  total_billed: number;
  total_paid: number;
}

export interface ExtendedHospitalAnalytics extends HospitalAnalytics {
  filters: {
    range: string;
    dateFrom: string | null;
    dateTo: string | null;
    doctorId: number | null;
    status: string;
  };
  patientAnalytics: {
    genderBreakdown: Array<{ label: string; count: number }>;
    registrations14d: Array<{ date: string; count: number }>;
  };
  revenueAnalytics: {
    byCategory: Array<{ category: string; total: number }>;
    billsByStatus: Array<{ status: string; count: number; total: number }>;
    monthlyPaid: Array<{ month: string; total: number }>;
  };
  operationsDaily14d: Array<{ date: string; total: number; completed: number }>;
  moduleCounts: {
    totalStaff: number;
    activeStaff: number;
    queueWaiting: number;
    queueInConsultation: number;
    openTickets: number;
    avgRating: number;
    totalReviews: number;
  };
  patientReports: PatientReportRow[];
}
