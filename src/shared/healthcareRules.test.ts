import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateBillTotals,
  detectAssistantIntent,
  escapeCsvCell,
  formatINR,
  getDoctorAvailableSlots,
  hasAdmissionOverlap,
  hasAppointmentConflict,
  isValidEmail,
  isValidPhone,
  validatePasswordStrength,
  validateSubscriptionTransition,
} from './healthcareRules';

test('appointment double-booking prevention detects active slot conflicts', () => {
  const existing = [
    { id: 1, doctorId: 10, date: '2026-12-28', time: '10:00', status: 'Confirmed' as const },
    { id: 2, doctorId: 10, date: '2026-12-28', time: '10:30', status: 'Cancelled' as const },
    { id: 3, doctorId: 10, date: '2026-12-28', time: '11:00', status: 'Pending' as const },
  ];

  assert.equal(hasAppointmentConflict(existing, 10, '2026-12-28', '10:00'), true);
  assert.equal(hasAppointmentConflict(existing, 10, '2026-12-28', '10:30'), false);
  assert.equal(hasAppointmentConflict(existing, 10, '2026-12-28', '11:00'), true);
  assert.equal(hasAppointmentConflict(existing, 10, '2026-12-28', '11:00', 3), false);
  assert.equal(hasAppointmentConflict(existing, 11, '2026-12-28', '10:00'), false);
});

test('doctor available slots respect working days and booked times', () => {
  const doctor = { availableDays: 'Mon,Wed,Fri', startTime: '09:00', endTime: '11:00', slotMinutes: 30 };
  const booked = [{ id: 1, doctorId: 1, date: '2026-12-28', time: '09:30', status: 'Confirmed' as const }];

  // 2026-12-28 is Monday
  const monday = getDoctorAvailableSlots(doctor, 1, '2026-12-28', booked);
  assert.equal(monday.daySupported, true);
  assert.equal(monday.slots.length, 4);
  assert.equal(monday.slots[0].available, true);
  assert.equal(monday.slots[1].available, false);

  // 2026-12-29 is Tuesday
  const tuesday = getDoctorAvailableSlots(doctor, 1, '2026-12-29', booked);
  assert.equal(tuesday.daySupported, false);
  assert.equal(tuesday.slots.length, 0);
});

test('room admission overlap prevents allocating occupied rooms', () => {
  const admissions = [
    { id: 1, roomId: 5, admissionDate: '2026-12-20', dischargeDate: null, status: 'Active' as const },
    { id: 2, roomId: 6, admissionDate: '2026-12-01', dischargeDate: '2026-12-05', status: 'Discharged' as const },
  ];

  assert.equal(hasAdmissionOverlap(admissions, 5, '2026-12-25', '2026-12-28'), true);
  assert.equal(hasAdmissionOverlap(admissions, 6, '2026-12-03', '2026-12-06'), true);
  assert.equal(hasAdmissionOverlap(admissions, 6, '2026-12-06', '2026-12-10'), false);
  assert.equal(hasAdmissionOverlap(admissions, 5, '2026-12-25', null, 1), false);
});

test('itemized INR billing calculates category totals accurately', () => {
  const totals = calculateBillTotals([
    { description: 'Consultation', category: 'consultation', quantity: 1, unitPrice: 800 },
    { description: 'Private Room', category: 'room', quantity: 3, unitPrice: 2500 },
    { description: 'Blood Panel', category: 'service', quantity: 2, unitPrice: 450.5 },
  ]);

  assert.equal(totals.consultationTotal, 800);
  assert.equal(totals.roomTotal, 7500);
  assert.equal(totals.otherTotal, 901);
  assert.equal(totals.grandTotal, 9201);
  assert.match(formatINR(totals.grandTotal), /₹/);
});

test('validation helpers enforce email, phone, and password rules', () => {
  assert.equal(isValidEmail('patient@example.com'), true);
  assert.equal(isValidEmail('invalid-email'), false);
  assert.equal(isValidPhone('+91 98765 43210'), true);
  assert.equal(isValidPhone('12345'), false);
  assert.equal(validatePasswordStrength('Weakpass').valid, false);
  assert.equal(validatePasswordStrength('Strong123').valid, true);
});

test('subscription transition validates upgrade, downgrade, cancel, and same', () => {
  assert.deepEqual(validateSubscriptionTransition('free', 'plus'), { allowed: true, action: 'upgrade' });
  assert.deepEqual(validateSubscriptionTransition('premium', 'plus'), { allowed: true, action: 'downgrade' });
  assert.deepEqual(validateSubscriptionTransition('plus', 'free'), { allowed: true, action: 'cancel' });
  assert.deepEqual(validateSubscriptionTransition('free', 'free'), { allowed: false, action: 'same' });
});

test('CSV export escaping neutralizes formula injection', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(escapeCsvCell('Regular text'), 'Regular text');
});

test('AI assistant intent recognition enforces role boundaries and clinical safety', () => {
  assert.equal(detectAssistantIntent('Can you prescribe medicine for chest pain?', 'patient').intent, 'medical_refusal');
  assert.equal(detectAssistantIntent('Show available rooms', 'admin').intent, 'available_rooms');
  assert.equal(detectAssistantIntent('Show available rooms', 'patient').intent, 'access_denied');
  assert.equal(detectAssistantIntent('Show all pending bills', 'patient').intent, 'access_denied');
  assert.equal(detectAssistantIntent('Show my pending bills', 'patient').intent, 'pending_bills');
  assert.equal(detectAssistantIntent('Confirm appointment #4', 'admin').entities.appointmentId, 4);
  assert.equal(detectAssistantIntent('Confirm appointment #4', 'patient').intent, 'access_denied');
  assert.equal(detectAssistantIntent('Find cardiologist doctors', 'patient').entities.specialization, 'Cardiology');
  assert.ok(detectAssistantIntent('Confirm appointment', 'admin').missingInfo);
});
