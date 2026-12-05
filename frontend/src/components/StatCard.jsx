export default function StatCard({
  title,
  value,
  subtitle,
  icon: Icon,
  accent = 'indigo',
  loading = false,
}) {
  const accentStyles = {
    indigo: 'bg-indigo-50 text-indigo-600',
    blue: 'bg-blue-50 text-blue-600',
    emerald: 'bg-emerald-50 text-emerald-600',
    amber: 'bg-amber-50 text-amber-600',
  };

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition-all duration-200 hover:shadow-card-hover">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500">
            {title}
          </p>
          {loading ? (
            <div className="mt-2 h-8 w-16 animate-pulse rounded-lg bg-slate-200" />
          ) : (
            <p className="mt-1.5 text-3xl font-bold tracking-tight text-slate-900">
              {value}
            </p>
          )}
          {subtitle && (
            <p className="mt-1.5 text-xs text-slate-500">{subtitle}</p>
          )}
        </div>
        {Icon && (
          <div
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              accentStyles[accent] || accentStyles.indigo
            }`}
          >
            <Icon className="h-5 w-5" />
          </div>
        )}
      </div>
    </div>
  );
}

