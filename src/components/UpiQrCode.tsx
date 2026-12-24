import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy } from 'lucide-react';
import { formatINR } from '../shared/healthcareRules';

interface UpiQrCodeProps {
  upiId: string;
  payeeName: string;
  amount: number;
  note: string;
  size?: number;
}

export function UpiQrCode({
  upiId,
  payeeName,
  amount,
  note,
  size = 196,
}: UpiQrCodeProps) {
  const safeUpiId = (upiId || 'royalshospital@upi').trim();
  const upiUri = `upi://pay?pa=${encodeURIComponent(safeUpiId)}&pn=${encodeURIComponent(
    payeeName || 'ROYALS Hospital'
  )}&am=${encodeURIComponent(Math.max(0, amount).toFixed(2))}&cu=INR&tn=${encodeURIComponent(
    note.slice(0, 60)
  )}`;

  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(upiUri, {
      width: size,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) {
          setDataUrl(url);
          setError('');
        }
      })
      .catch(() => {
        if (active) setError('Could not generate QR code.');
      });
    return () => {
      active = false;
    };
  }, [upiUri, size]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(safeUpiId);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors inside restricted iframes
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 p-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
      <div className="bg-white p-2 rounded-md border border-slate-200 shadow-xs">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`UPI QR code to pay ${formatINR(amount)} to ${payeeName}`}
            width={size}
            height={size}
            className="block rounded-sm"
          />
        ) : (
          <div
            style={{ width: size, height: size }}
            className="flex items-center justify-center text-xs text-slate-500"
          >
            {error || 'Generating QR…'}
          </div>
        )}
      </div>

      <div className="text-center space-y-1">
        <p className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
          Scan to Pay {formatINR(amount)}
        </p>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Works with Google Pay, PhonePe, Paytm, BHIM & all UPI apps
        </p>
      </div>

      <div className="flex items-center gap-2 px-3 py-1.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs">
        <span className="font-mono text-slate-800 dark:text-slate-200">{safeUpiId}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}
