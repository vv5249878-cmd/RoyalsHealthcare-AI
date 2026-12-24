import { useState } from 'react';
import { ArrowLeft, Banknote, QrCode, Smartphone, X } from 'lucide-react';
import type { SubscriptionPlan } from '../lib/types';
import { formatINR } from '../shared/healthcareRules';
import { UpiQrCode } from './UpiQrCode';

interface PlanPaymentModalProps {
  plan: SubscriptionPlan;
  hospitalName: string;
  hospitalUpiId: string;
  onClose: () => void;
  onConfirm: (payload: {
    planCode: 'free' | 'plus' | 'premium';
    paymentMethod: 'upi' | 'qr' | 'cash' | 'free';
    upiId?: string;
    paymentReference?: string;
  }) => Promise<void>;
}

export function PlanPaymentModal({
  plan,
  hospitalName,
  hospitalUpiId,
  onClose,
  onConfirm,
}: PlanPaymentModalProps) {
  const [step, setStep] = useState<'details' | 'payment'>('details');
  const [method, setMethod] = useState<'qr' | 'upi' | 'cash'>('qr');
  const [payerUpiId, setPayerUpiId] = useState('');
  const [reference, setReference] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async () => {
    setError('');
    if (plan.code !== 'free' && method === 'upi' && !payerUpiId.trim()) {
      setError('Please enter your UPI ID (for example: name@okaxis).');
      return;
    }
    if (plan.code !== 'free' && (method === 'qr' || method === 'upi') && !reference.trim()) {
      setError('Please enter the UPI transaction / UTR reference number after paying.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm({
        planCode: plan.code,
        paymentMethod: plan.code === 'free' ? 'free' : method,
        upiId: payerUpiId.trim() || undefined,
        paymentReference:
          reference.trim() ||
          (method === 'cash' ? `CASH-${Date.now().toString().slice(-6)}` : undefined),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate plan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="plan-modal-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            {step === 'payment' && (
              <button
                type="button"
                onClick={() => setStep('details')}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md cursor-pointer"
                aria-label="Back to plan details"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <div>
              <h2 id="plan-modal-title" className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                {step === 'details' ? `${plan.name} Details` : `Pay for ${plan.name}`}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatINR(plan.monthlyPrice)} / month · {hospitalName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-md cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {step === 'details' ? (
            <>
              <div className="p-4 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 space-y-1">
                <p className="text-2xl font-bold text-blue-900 dark:text-blue-100 tabular-nums">
                  {formatINR(plan.monthlyPrice)}
                  <span className="text-sm font-normal text-blue-700 dark:text-blue-300"> / month</span>
                </p>
                <p className="text-sm text-blue-800 dark:text-blue-200 leading-relaxed">
                  {plan.description}
                </p>
              </div>

              <div className="space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  What’s included in {plan.name}
                </h3>
                <ul className="space-y-2 text-sm text-slate-700 dark:text-slate-300">
                  {plan.features.map((feat) => (
                    <li key={feat} className="leading-snug flex gap-2">
                      <span className="text-blue-700 dark:text-blue-400 font-bold">✓</span>
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <p className="text-xs text-slate-500 dark:text-slate-400">
                Essential appointment booking always remains available on the Free Plan. Paid plans provide administrative convenience tools only and never affect medical priority.
              </p>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Cancel
                </button>
                {plan.code === 'free' ? (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleSubmit()}
                    className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
                  >
                    {submitting ? 'Updating…' : 'Switch to Free Plan'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setStep('payment')}
                    className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md cursor-pointer"
                  >
                    Continue to Payment
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Select Payment Method
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'qr' as const, label: 'Scan QR', icon: QrCode },
                    { id: 'upi' as const, label: 'UPI ID', icon: Smartphone },
                    { id: 'cash' as const, label: 'Cash at Desk', icon: Banknote },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = method === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setMethod(opt.id);
                          setError('');
                        }}
                        className={`flex flex-col items-center gap-1.5 p-3 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-500'
                            : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {(method === 'qr' || method === 'upi') && (
                <UpiQrCode
                  upiId={hospitalUpiId}
                  payeeName={hospitalName}
                  amount={plan.monthlyPrice}
                  note={`${plan.name} Subscription`}
                />
              )}

              {method === 'upi' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Your UPI ID
                  </label>
                  <input
                    type="text"
                    value={payerUpiId}
                    onChange={(e) => setPayerUpiId(e.target.value)}
                    placeholder="example@okaxis"
                    className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              {(method === 'qr' || method === 'upi') && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    UPI Transaction / UTR Reference Number
                  </label>
                  <input
                    type="text"
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. 435812904567"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    This payment reference will be saved securely in the hospital database for your records.
                  </p>
                </div>
              )}

              {method === 'cash' && (
                <div className="p-4 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-sm text-amber-900 dark:text-amber-100">
                  Please pay <strong className="tabular-nums">{formatINR(plan.monthlyPrice)}</strong> in cash at the hospital billing reception. Your selection will be recorded in the database for administrator confirmation.
                </div>
              )}

              {error && (
                <p className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-md px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep('details')}
                  className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSubmit()}
                  className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
                >
                  {submitting ? 'Saving Payment…' : `Confirm & Activate ${plan.name}`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
