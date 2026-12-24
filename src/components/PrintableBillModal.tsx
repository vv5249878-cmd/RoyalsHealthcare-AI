import { Printer, X } from 'lucide-react';
import type { BillRow, HospitalSettings } from '../lib/types';
import { formatINR } from '../shared/healthcareRules';

interface PrintableBillModalProps {
  bill: BillRow;
  settings: HospitalSettings;
  onClose: () => void;
}

export function PrintableBillModal({ bill, settings, onClose }: PrintableBillModalProps) {
  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Invoice ${bill.bill_number}`}
    >
      <div className="bg-white rounded-lg border border-slate-200 max-w-2xl w-full max-h-[90vh] overflow-y-auto print-only-card">
        <div className="p-6 border-b border-slate-200 flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-slate-900">
              {settings.hospitalName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {settings.address}, {settings.city} · {settings.phone}
            </p>
          </div>
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-3 py-1.5 text-xs font-medium text-white bg-sky-600 hover:bg-sky-700 rounded-md inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              Print Invoice
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-6 text-sm">
          <div className="flex flex-wrap justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Invoice Number</p>
              <p className="font-mono font-medium text-slate-900 tabular-nums">{bill.bill_number}</p>
              <p className="text-xs text-slate-500 mt-2">Bill Date</p>
              <p className="text-slate-800 tabular-nums">{bill.bill_date}</p>
            </div>
            <div className="text-right">
              <p className="text-xs text-slate-500">Payment Status</p>
              <p className="font-semibold text-slate-900">{bill.payment_status}</p>
              {bill.patient_name && (
                <>
                  <p className="text-xs text-slate-500 mt-2">Billed To</p>
                  <p className="text-slate-900 font-medium">{bill.patient_name}</p>
                  <p className="text-xs text-slate-500">{bill.patient_email}</p>
                </>
              )}
            </div>
          </div>

          <div className="border border-slate-200 rounded-md overflow-hidden">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Description</th>
                  <th className="px-4 py-2.5 font-medium">Category</th>
                  <th className="px-4 py-2.5 font-medium text-right">Qty</th>
                  <th className="px-4 py-2.5 font-medium text-right">Unit Price</th>
                  <th className="px-4 py-2.5 font-medium text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bill.items.map((item) => (
                  <tr key={item.id}>
                    <td className="px-4 py-2.5 text-slate-800">{item.description}</td>
                    <td className="px-4 py-2.5 text-slate-500 capitalize">{item.category}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{item.quantity}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatINR(item.unit_price)}</td>
                    <td className="px-4 py-2.5 text-right font-medium tabular-nums">
                      {formatINR(item.line_total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <div className="w-64 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Consultation</span>
                <span className="tabular-nums">{formatINR(bill.consultation_amount)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Room charges</span>
                <span className="tabular-nums">{formatINR(bill.room_amount)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Other services</span>
                <span className="tabular-nums">{formatINR(bill.other_amount)}</span>
              </div>
              <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-2">
                <span>Total (INR)</span>
                <span className="tabular-nums">{formatINR(bill.total_amount)}</span>
              </div>
            </div>
          </div>

          {bill.notes && (
            <p className="text-xs text-slate-600 border-t border-slate-100 pt-4">
              Notes: {bill.notes}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
