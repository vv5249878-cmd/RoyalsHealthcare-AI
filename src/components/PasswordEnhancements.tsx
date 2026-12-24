import { AlertTriangle, Check, X } from 'lucide-react';

interface PasswordStrengthMeterProps {
  password: string;
  theme?: 'light' | 'dark';
}

export function evaluatePasswordRules(password: string) {
  return [
    { key: 'len', label: '8+ characters', met: password.length >= 8 },
    { key: 'upper', label: 'Uppercase', met: /[A-Z]/.test(password) },
    { key: 'lower', label: 'Lowercase', met: /[a-z]/.test(password) },
    { key: 'num', label: 'Number', met: /\d/.test(password) },
  ];
}

export function PasswordStrengthMeter({ password, theme = 'light' }: PasswordStrengthMeterProps) {
  if (!password) return null;
  const rules = evaluatePasswordRules(password);
  const score = rules.filter((r) => r.met).length;

  const strengthLabel =
    score <= 1 ? 'Weak' : score === 2 ? 'Fair' : score === 3 ? 'Good' : 'Strong';
  const barColor =
    score <= 1
      ? 'bg-red-500'
      : score === 2
        ? 'bg-amber-500'
        : score === 3
          ? 'bg-sky-500'
          : 'bg-emerald-500';
  const textTone =
    score <= 1
      ? theme === 'dark'
        ? 'text-red-300'
        : 'text-red-700'
      : score === 2
        ? theme === 'dark'
          ? 'text-amber-300'
          : 'text-amber-700'
        : score === 3
          ? theme === 'dark'
            ? 'text-sky-300'
            : 'text-sky-700'
          : theme === 'dark'
            ? 'text-emerald-300'
            : 'text-emerald-700';

  const trackBg = theme === 'dark' ? 'bg-slate-800' : 'bg-slate-200';
  const unmetColor = theme === 'dark' ? 'text-slate-400' : 'text-slate-500';
  const metColor = theme === 'dark' ? 'text-emerald-300' : 'text-emerald-700';

  return (
    <div className="mt-2 space-y-1.5" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-4 gap-1 flex-1">
          {[1, 2, 3, 4].map((step) => (
            <div
              key={step}
              className={`h-1.5 rounded-full transition-colors duration-200 ${
                step <= score ? barColor : trackBg
              }`}
            />
          ))}
        </div>
        <span className={`text-[11px] font-semibold tabular-nums ${textTone}`}>
          {strengthLabel}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {rules.map((rule) => (
          <span
            key={rule.key}
            className={`inline-flex items-center gap-1 text-[11px] ${
              rule.met ? metColor : unmetColor
            }`}
          >
            {rule.met ? (
              <Check className="w-3 h-3" aria-hidden="true" />
            ) : (
              <X className="w-3 h-3 opacity-60" aria-hidden="true" />
            )}
            {rule.label}
          </span>
        ))}
      </div>
    </div>
  );
}

export function CapsLockHint({ visible, theme = 'light' }: { visible: boolean; theme?: 'light' | 'dark' }) {
  if (!visible) return null;
  return (
    <p
      role="status"
      className={`mt-1.5 inline-flex items-center gap-1 text-[11px] font-medium ${
        theme === 'dark' ? 'text-amber-300' : 'text-amber-700 dark:text-amber-300'
      }`}
    >
      <AlertTriangle className="w-3.5 h-3.5" aria-hidden="true" />
      Caps Lock is on
    </p>
  );
}
