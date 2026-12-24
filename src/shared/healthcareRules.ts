export type UserRole = 'admin' | 'patient';

export type AppointmentStatus =
  | 'Pending'
  | 'Confirmed'
  | 'Completed'
  | 'Cancelled'
  | 'Rescheduled';

export type RoomStatus = 'Available' | 'Occupied' | 'Maintenance';

export type BillStatus = 'Pending' | 'Paid' | 'Failed' | 'Refunded';

export type PlanCode = 'free' | 'plus' | 'premium';

export interface AppointmentSlotRef {
  id?: number;
  doctorId: number;
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  status: AppointmentStatus;
}

export interface AdmissionRef {
  id?: number;
  roomId: number;
  admissionDate: string; // YYYY-MM-DD or ISO
  dischargeDate?: string | null;
  status: 'Active' | 'Discharged';
}

export interface BillItemInput {
  description: string;
  category: 'consultation' | 'room' | 'service';
  quantity: number;
  unitPrice: number;
}

export interface DoctorScheduleRef {
  availableDays: string; // e.g. "Mon,Tue,Wed,Thu,Fri"
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  slotMinutes?: number;
}

const ACTIVE_APPOINTMENT_STATUSES: ReadonlySet<AppointmentStatus> = new Set([
  'Pending',
  'Confirmed',
  'Rescheduled',
]);

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function formatINR(amount: number): string {
  const numeric = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: numeric % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim().toLowerCase();
  if (trimmed.length < 5 || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

export function isValidPhone(phone: string): boolean {
  const digits = phone.replace(/[\s\-()+]/g, '');
  return /^\d{7,15}$/.test(digits);
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  message: string;
} {
  if (password.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one uppercase letter.' };
  }
  if (!/[a-z]/.test(password)) {
    return { valid: false, message: 'Password must include at least one lowercase letter.' };
  }
  if (!/\d/.test(password)) {
    return { valid: false, message: 'Password must include at least one number.' };
  }
  return { valid: true, message: '' };
}

export function isValidIsoDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === dateStr;
}

export function isValidTimeHHMM(timeStr: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(timeStr);
}

export function hasAppointmentConflict(
  existing: AppointmentSlotRef[],
  doctorId: number,
  date: string,
  time: string,
  excludeId?: number
): boolean {
  return existing.some(
    (appt) =>
      appt.doctorId === doctorId &&
      appt.date === date &&
      appt.time === time &&
      ACTIVE_APPOINTMENT_STATUSES.has(appt.status) &&
      (excludeId === undefined || appt.id !== excludeId)
  );
}

function timeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function generateTimeSlots(
  startTime: string,
  endTime: string,
  slotMinutes = 30
): string[] {
  if (!isValidTimeHHMM(startTime) || !isValidTimeHHMM(endTime) || slotMinutes < 10) {
    return [];
  }
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  if (start >= end) return [];

  const slots: string[] = [];
  for (let t = start; t + slotMinutes <= end; t += slotMinutes) {
    slots.push(minutesToTime(t));
  }
  return slots;
}

export function getDoctorAvailableSlots(
  doctor: DoctorScheduleRef,
  doctorId: number,
  date: string,
  existing: AppointmentSlotRef[]
): { daySupported: boolean; slots: Array<{ time: string; available: boolean }> } {
  if (!isValidIsoDate(date)) {
    return { daySupported: false, slots: [] };
  }
  const parsedDate = new Date(`${date}T00:00:00Z`);
  const dayToken = DAY_NAMES[parsedDate.getUTCDay()];
  const allowedDays = doctor.availableDays
    .split(',')
    .map((d) => d.trim().slice(0, 3).toLowerCase())
    .filter(Boolean);

  if (!allowedDays.includes(dayToken.toLowerCase())) {
    return { daySupported: false, slots: [] };
  }

  const allSlots = generateTimeSlots(
    doctor.startTime,
    doctor.endTime,
    doctor.slotMinutes ?? 30
  );

  return {
    daySupported: true,
    slots: allSlots.map((time) => ({
      time,
      available: !hasAppointmentConflict(existing, doctorId, date, time),
    })),
  };
}

export function hasAdmissionOverlap(
  existing: AdmissionRef[],
  roomId: number,
  admissionDate: string,
  dischargeDate?: string | null,
  excludeId?: number
): boolean {
  const startA = new Date(admissionDate).getTime();
  const endA = dischargeDate ? new Date(dischargeDate).getTime() : Number.POSITIVE_INFINITY;
  if (Number.isNaN(startA) || Number.isNaN(endA) || endA < startA) {
    return true;
  }

  return existing.some((adm) => {
    if (adm.roomId !== roomId) return false;
    if (excludeId !== undefined && adm.id === excludeId) return false;
    const startB = new Date(adm.admissionDate).getTime();
    const endB =
      adm.status === 'Active' || !adm.dischargeDate
        ? Number.POSITIVE_INFINITY
        : new Date(adm.dischargeDate).getTime();
    return startA <= endB && startB <= endA;
  });
}

export function calculateBillTotals(items: BillItemInput[]): {
  consultationTotal: number;
  roomTotal: number;
  otherTotal: number;
  grandTotal: number;
} {
  let consultationTotal = 0;
  let roomTotal = 0;
  let otherTotal = 0;

  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    const line = Math.round(qty * price * 100) / 100;
    if (item.category === 'consultation') {
      consultationTotal += line;
    } else if (item.category === 'room') {
      roomTotal += line;
    } else {
      otherTotal += line;
    }
  }

  const grandTotal = Math.round((consultationTotal + roomTotal + otherTotal) * 100) / 100;
  return {
    consultationTotal: Math.round(consultationTotal * 100) / 100,
    roomTotal: Math.round(roomTotal * 100) / 100,
    otherTotal: Math.round(otherTotal * 100) / 100,
    grandTotal,
  };
}

export function validateSubscriptionTransition(
  currentPlan: PlanCode,
  targetPlan: PlanCode
): { allowed: boolean; action: 'upgrade' | 'downgrade' | 'cancel' | 'same' } {
  const rank: Record<PlanCode, number> = { free: 0, plus: 1, premium: 2 };
  if (currentPlan === targetPlan) {
    return { allowed: false, action: 'same' };
  }
  if (targetPlan === 'free') {
    return { allowed: true, action: currentPlan === 'free' ? 'same' : 'cancel' };
  }
  return {
    allowed: true,
    action: rank[targetPlan] > rank[currentPlan] ? 'upgrade' : 'downgrade',
  };
}

export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection characters
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface AssistantIntentResult {
  intent:
    | 'medical_refusal'
    | 'access_denied'
    | 'today_appointments'
    | 'pending_requests'
    | 'available_doctors'
    | 'available_rooms'
    | 'pending_bills'
    | 'appointment_history'
    | 'find_patient_appointment'
    | 'my_room'
    | 'my_subscription'
    | 'hospital_summary'
    | 'confirm_appointment_prompt'
    | 'help';
  entities: {
    searchTerm?: string;
    appointmentId?: number;
    specialization?: string;
  };
  missingInfo?: string;
}

export function detectAssistantIntent(
  rawMessage: string,
  role: UserRole
): AssistantIntentResult {
  const text = rawMessage.trim();
  const lower = text.toLowerCase();

  // Strict clinical safety boundary: administrative assistant only
  const medicalKeywords = [
    'diagnos',
    'prescrib',
    'medicine',
    'medication',
    'dosage',
    'symptom',
    'chest pain',
    'fever',
    'treatment for',
    'cure for',
    'antibiotic',
    'painkiller',
    'medical advice',
    'should i take',
  ];
  if (medicalKeywords.some((kw) => lower.includes(kw))) {
    return { intent: 'medical_refusal', entities: {} };
  }

  // Extract optional appointment ID (e.g., "confirm appointment 4", "#12")
  const idMatch = lower.match(/(?:appointment\s*#?|#)\s*(\d+)/);
  const appointmentId = idMatch ? Number(idMatch[1]) : undefined;

  // Confirm appointment action (admin only)
  if (lower.includes('confirm appointment')) {
    if (role !== 'admin') {
      return { intent: 'access_denied', entities: {} };
    }
    if (!appointmentId) {
      return {
        intent: 'confirm_appointment_prompt',
        entities: {},
        missingInfo: 'Please provide the appointment ID number (for example: "Confirm appointment #3").',
      };
    }
    return { intent: 'confirm_appointment_prompt', entities: { appointmentId } };
  }

  // Pending bills
  if (lower.includes('pending bill') || lower.includes('unpaid bill') || lower.includes('bills')) {
    if (role === 'patient' && (lower.includes('all ') || lower.includes('other'))) {
      return { intent: 'access_denied', entities: {} };
    }
    return { intent: 'pending_bills', entities: {} };
  }

  // Available rooms vs patient's own room
  if (lower.includes('room') || lower.includes('bed') || lower.includes('admission')) {
    if (role === 'admin') {
      return { intent: 'available_rooms', entities: {} };
    }
    if (lower.includes('all room') || lower.includes('available room') || lower.includes('occupied')) {
      return { intent: 'access_denied', entities: {} };
    }
    return { intent: 'my_room', entities: {} };
  }

  // Patient appointment lookup (admin only)
  if (lower.includes('find') && lower.includes('patient')) {
    if (role !== 'admin') {
      return { intent: 'access_denied', entities: {} };
    }
    const forMatch = text.match(/(?:for|named|patient)\s+([a-zA-Z\s]{2,40})/i);
    const searchTerm = forMatch ? forMatch[1].replace(/appointments?|records?/gi, '').trim() : '';
    if (!searchTerm) {
      return {
        intent: 'find_patient_appointment',
        entities: {},
        missingInfo: 'Please include the patient name or email (for example: "Find patient Ananya").',
      };
    }
    return { intent: 'find_patient_appointment', entities: { searchTerm } };
  }

  // Today's pending requests
  if (lower.includes('pending') && (lower.includes('request') || lower.includes('appointment'))) {
    return { intent: 'pending_requests', entities: {} };
  }

  // Today's appointments
  if (lower.includes('today')) {
    return { intent: 'today_appointments', entities: {} };
  }

  // Subscription info
  if (lower.includes('subscription') || lower.includes('plan')) {
    if (role === 'admin' && (lower.includes('all') || lower.includes('active'))) {
      return { intent: 'hospital_summary', entities: {} };
    }
    return { intent: 'my_subscription', entities: {} };
  }

  // Available doctors
  if (lower.includes('doctor') || lower.includes('specialist') || lower.includes('cardiolog') || lower.includes('orthoped') || lower.includes('pediatr') || lower.includes('neurolog')) {
    let specialization: string | undefined;
    if (lower.includes('cardiolog')) specialization = 'Cardiology';
    else if (lower.includes('orthoped')) specialization = 'Orthopedics';
    else if (lower.includes('pediatr')) specialization = 'Pediatrics';
    else if (lower.includes('neurolog')) specialization = 'Neurology';
    else if (lower.includes('internal')) specialization = 'Internal Medicine';
    return { intent: 'available_doctors', entities: { specialization } };
  }

  // Appointment history
  if (lower.includes('appointment') || lower.includes('history') || lower.includes('schedule') || lower.includes('booking')) {
    return { intent: 'appointment_history', entities: {} };
  }

  // Hospital overview / stats (admin only)
  if (lower.includes('summary') || lower.includes('report') || lower.includes('overview') || lower.includes('stats') || lower.includes('count')) {
    if (role !== 'admin') {
      return { intent: 'access_denied', entities: {} };
    }
    return { intent: 'hospital_summary', entities: {} };
  }

  return { intent: 'help', entities: {} };
}
