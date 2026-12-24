import { useState } from 'react';
import { Banknote, QrCode, Smartphone, X } from 'lucide-react';
import type { BillRow } from '../lib/types';
import { formatINR } from '../shared/healthcareRules';
import { UpiQrCode } from './UpiQrCode';

interface BillPaymentModalProps {
  bill: BillRow;
  hospitalName: string;
  hospitalUpiId: string;
  mode: 'patient' | 'admin';
  onClose: () => void;
  onConfirm: (payload: {
    method: 'cash' | 'upi';
    upiId?: string;
    referenceId?: string;
  }) => Promise<void>;
}

export function BillPaymentModal({
  bill,
  hospitalName,
  hospitalUpiId,
  mode,
  onClose,
  onConfirm,
}: BillPaymentModalProps) {
  const [method, setMethod] = useState<'upi' | 'cash'>('upi');
  const [upiTab, setUpiTab] = useState<'qr' | 'id'>('qr');
  const [payerUpiId, setPayerUpiId] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleConfirm = async () => {
    setError('');
    if (method === 'upi' && upiTab === 'id' && !payerUpiId.trim()) {
      setError('Please enter the UPI ID used for payment.');
      return;
    }
    if (method === 'upi' && !referenceId.trim()) {
      setError('Please enter the UPI transaction / UTR reference ID so we can save it in the database.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirm({
        method,
        upiId: method === 'upi' ? payerUpiId.trim() || undefined : undefined,
        referenceId:
          referenceId.trim() ||
          (method === 'cash' ? `CASH-${bill.bill_number}` : undefined),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment could not be recorded.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-pay-title"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md max-h-[92vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
          <div>
            <h2 id="bill-pay-title" className="font-display text-base font-semibold text-slate-900 dark:text-white">
              {mode === 'admin' ? 'Record Bill Payment' : 'Pay Hospital Bill'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {bill.bill_number} · Amount Due: <strong className="text-slate-900 dark:text-white">{formatINR(bill.total_amount)}</strong>
            </p>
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

        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => {
                setMethod('upi');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                method === 'upi'
                  ? 'border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              UPI / QR
            </button>
            <button
              type="button"
              onClick={() => {
                setMethod('cash');
                setError('');
              }}
              className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer ${
                method === 'cash'
                  ? 'border-blue-700 bg-blue-50 text-blue-800 dark:bg-blue-950/70 dark:text-blue-200 dark:border-blue-500'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Banknote className="w-4 h-4" />
              Cash
            </button>
          </div>

          {method === 'upi' && (
            <div className="space-y-4">
              <div className="flex gap-1 p-1 rounded-md bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setUpiTab('qr')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    upiTab === 'qr'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <QrCode className="w-3.5 h-3.5" />
                  Scan QR
                </button>
                <button
                  type="button"
                  onClick={() => setUpiTab('id')}
                  className={`flex-1 py-1.5 text-xs font-medium rounded inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                    upiTab === 'id'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  Enter UPI ID
                </button>
              </div>

              <UpiQrCode
                upiId={hospitalUpiId}
                payeeName={hospitalName}
                amount={bill.total_amount}
                note={`Bill ${bill.bill_number}`}
                size={180}
              />

              {upiTab === 'id' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Payer UPI ID
                  </label>
                  <input
                    type="text"
                    value={payerUpiId}
                    onChange={(e) => setPayerUpiId(e.target.value)}
                    placeholder="name@okicici"
                    className="w-full px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  UPI Transaction / UTR Reference ID
                </label>
                <input
                  type="text"
                  value={referenceId}
                  onChange={(e) => setReferenceId(e.target.value)}
                  placeholder="Enter 12-digit UTR / Ref ID"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
            </div>
          )}

          {method === 'cash' && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-100 leading-relaxed">
                {mode === 'admin'
                  ? `Confirm cash receipt of ${formatINR(bill.total_amount)} for ${bill.bill_number}. Payment details will be stored permanently in the database.`
                  : `Recording Cash payment of ${formatINR(bill.total_amount)}. Please complete cash handover at the billing counter. Receipt details will be saved to your billing history.`}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Cash Receipt Reference (Optional)
                </label>
                <input
                  type="text"
                  value={referenceId}
                  onChange={(e) => setReferenceId(e.target.value)}
                  placeholder={`CASH-${bill.bill_number}`}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-white"
                />
              </div>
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
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirm()}
              className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-md disabled:opacity-50 cursor-pointer"
            >
              {submitting ? 'Recording…' : method === 'upi' ? 'Save UPI Payment' : 'Save Cash Payment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
