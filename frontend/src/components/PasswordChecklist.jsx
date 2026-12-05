import { Check, Circle } from 'lucide-react';
import { getPasswordChecks } from '../utils/passwordUtils';

export default function PasswordChecklist({ password }) {
  const checks = getPasswordChecks(password);
  return (
    <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-100 bg-slate-50/80 p-2.5 dark:border-slate-800 dark:bg-slate-800/50">
      {checks.map((item) => (
        <div
          key={item.key}
          className={`flex items-center gap-1.5 text-[11px] font-medium ${
            item.met
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-slate-400 dark:text-slate-500'
          }`}
        >
          {item.met ? (
            <Check className="h-3 w-3 shrink-0" />
          ) : (
            <Circle className="h-2.5 w-2.5 shrink-0" />
          )}
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}
