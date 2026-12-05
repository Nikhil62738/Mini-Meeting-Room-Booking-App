export default function StatusBadge({ status }) {
  const config = {
    Approved: {
      badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
      dot: 'bg-emerald-500',
    },
    Pending: {
      badge: 'bg-amber-50 text-amber-700 ring-amber-600/20',
      dot: 'bg-amber-500',
    },
    'Pending Approval': {
      badge: 'bg-amber-50 text-amber-700 ring-amber-600/20',
      dot: 'bg-amber-500',
    },
    Rejected: {
      badge: 'bg-rose-50 text-rose-700 ring-rose-600/20',
      dot: 'bg-rose-500',
    },
    Cancelled: {
      badge: 'bg-slate-100 text-slate-600 ring-slate-500/20',
      dot: 'bg-slate-400',
    },
    Completed: {
      badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
      dot: 'bg-indigo-500',
    },
    Upcoming: {
      badge: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
      dot: 'bg-indigo-600',
    },
    Ongoing: {
      badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
      dot: 'bg-emerald-500 animate-pulse',
    },
  };

  const style = config[status] || config.Approved;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${style.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {status || 'Approved'}
    </span>
  );
}

export function PriorityBadge({ priority = 'Normal' }) {
  const config = {
    Low: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    Normal: 'bg-blue-50 text-blue-700 ring-blue-600/20',
    High: 'bg-amber-50 text-amber-700 ring-amber-600/20',
    Urgent: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  };

  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset ${
        config[priority] || config.Normal
      }`}
    >
      {priority}
    </span>
  );
}
