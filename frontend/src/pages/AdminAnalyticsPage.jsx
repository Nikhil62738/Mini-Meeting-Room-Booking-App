import { useState, useEffect, useCallback } from 'react';
import {
  BarChart3,
  Settings,
  Loader2,
  Users,
  Building2,
  CalendarCheck2,
  Clock,
  FileSpreadsheet,
  FileText,
  ShieldCheck,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import StatCard from '../components/StatCard';
import { adminService } from '../services/adminService';
import { bookingService } from '../services/bookingService';
import { extractApiError } from '../services/api';
import { useToast } from '../components/ToastProvider';

export default function AdminAnalyticsPage() {
  const toast = useToast();
  const [analytics, setAnalytics] = useState(null);
  const [policy, setPolicy] = useState(null);
  const [overlapAudit, setOverlapAudit] = useState(null);
  const [auditing, setAuditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingPolicy, setSavingPolicy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [analyticsRes, policyRes, auditRes] = await Promise.all([
        adminService.getAnalytics(),
        adminService.getPolicies(),
        bookingService.auditScheduleOverlaps(),
      ]);
      setAnalytics(analyticsRes.data);
      setPolicy(policyRes.data);
      setOverlapAudit(auditRes.data);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const handleRunAudit = async () => {
    setAuditing(true);
    try {
      const res = await bookingService.auditScheduleOverlaps();
      setOverlapAudit(res.data);
      toast.success(res.message);
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setAuditing(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    if (!policy) return;
    setSavingPolicy(true);
    try {
      const res = await adminService.updatePolicies({
        minBookingDurationMinutes: Number(policy.minBookingDurationMinutes),
        maxBookingDurationMinutes: Number(policy.maxBookingDurationMinutes),
        maxDailyBookingHoursPerEmployee: Number(
          policy.maxDailyBookingHoursPerEmployee
        ),
        maxAdvanceBookingDays: Number(policy.maxAdvanceBookingDays),
        maxActiveBookingsPerUser: Number(policy.maxActiveBookingsPerUser),
        maxRecurringOccurrences: Number(policy.maxRecurringOccurrences),
        requireApprovalForBookings: Boolean(policy.requireApprovalForBookings),
        requireApprovalForHighPriority: Boolean(
          policy.requireApprovalForHighPriority
        ),
        allowSameDayBooking: Boolean(policy.allowSameDayBooking),
        allowRecurringBookings: Boolean(policy.allowRecurringBookings),
        workingHoursStart: policy.workingHoursStart,
        workingHoursEnd: policy.workingHoursEnd,
      });
      setPolicy(res.data);
      toast.success('Workspace booking policies updated.');
    } catch (err) {
      toast.error(extractApiError(err).message);
    } finally {
      setSavingPolicy(false);
    }
  };

  if (loading || !analytics || !policy) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-2xl bg-white" />
          ))}
        </div>
        <div className="h-64 animate-pulse rounded-2xl bg-white" />
      </div>
    );
  }

  const maxRoomBookings = Math.max(
    1,
    ...(analytics.bookingsByRoom || []).map((r) => r.totalBookings)
  );

  return (
    <div className="space-y-8">
      {/* Export Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-3.5 shadow-card">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            Workspace Reports &amp; Exports
          </h2>
          <p className="text-xs text-slate-500">
            Download full reservation and utilization reports directly from MongoDB
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              bookingService
                .downloadExport('excel')
                .then(() => toast.success('Excel report downloaded.'))
                .catch((err) => toast.error(extractApiError(err).message))
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-600 hover:text-white"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() =>
              bookingService
                .downloadExport('pdf')
                .then(() => toast.success('PDF report downloaded.'))
                .catch((err) => toast.error(extractApiError(err).message))
            }
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-600 hover:text-white"
          >
            <FileText className="h-4 w-4" />
            Export PDF (.pdf)
          </button>
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          title="Total Bookings"
          value={analytics.summary.totalBookings}
          subtitle="All recorded reservations"
          icon={CalendarCheck2}
          accent="indigo"
        />
        <StatCard
          title="Today's Bookings"
          value={analytics.summary.todaysBookings}
          subtitle="Meetings scheduled today"
          icon={Clock}
          accent="blue"
        />
        <StatCard
          title="Active Rooms"
          value={`${analytics.summary.activeRooms}/${analytics.summary.totalRooms}`}
          subtitle="Available in catalog"
          icon={Building2}
          accent="emerald"
        />
        <StatCard
          title="Registered Users"
          value={analytics.summary.totalUsers}
          subtitle="Employees, Managers & Admins"
          icon={Users}
          accent="amber"
        />
      </div>

      {/* Admin Schedule Overlap Cross-Check Audit */}
      {overlapAudit && (
        <div
          className={`rounded-2xl border p-5 shadow-card ${
            overlapAudit.isClean
              ? 'border-emerald-200 bg-emerald-50/50'
              : 'border-rose-200 bg-rose-50/60'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              {overlapAudit.isClean ? (
                <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
              ) : (
                <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
              )}
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Admin Schedule Cross-Check Audit
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {overlapAudit.isClean
                    ? `Verified ${overlapAudit.totalBookingsChecked} active scheduled meeting(s) across all rooms and dates — 0 overlaps found.`
                    : `Found ${overlapAudit.overlapCount} overlapping schedule pair(s) across ${overlapAudit.totalBookingsChecked} meeting(s).`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRunAudit}
              disabled={auditing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${auditing ? 'animate-spin' : ''}`}
              />
              {auditing ? 'Checking...' : 'Re-run Cross-Check'}
            </button>
          </div>
          {!overlapAudit.isClean && overlapAudit.overlaps?.length > 0 && (
            <div className="mt-3 space-y-2 border-t border-rose-200 pt-3 text-xs text-rose-900">
              {overlapAudit.overlaps.map((item, idx) => (
                <div key={idx} className="rounded-lg bg-white/80 px-3 py-2">
                  <span className="font-semibold">
                    {item.roomName} ({item.bookingDate}):
                  </span>{' '}
                  {item.firstBooking.startTime}–{item.firstBooking.endTime} (
                  {item.firstBooking.userName}) overlaps with{' '}
                  {item.secondBooking.startTime}–{item.secondBooking.endTime} (
                  {item.secondBooking.userName})
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Analytics Reports */}
        <div className="space-y-6 lg:col-span-7">
          <div className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
              <BarChart3 className="h-5 w-5 text-indigo-600" />
              <h2 className="text-base font-semibold text-slate-900">
                Room Utilization Report
              </h2>
            </div>

            {analytics.bookingsByRoom.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No booking data recorded yet.
              </p>
            ) : (
              <div className="mt-4 space-y-3.5">
                {analytics.bookingsByRoom.map((item) => {
                  const pct = Math.round((item.totalBookings / maxRoomBookings) * 100);
                  return (
                    <div key={item.roomName}>
                      <div className="mb-1 flex justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          {item.roomName}
                        </span>
                        <span className="text-slate-500">
                          {item.totalBookings} bookings ({item.totalHours} hrs)
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-600"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
              <h3 className="text-sm font-semibold text-slate-900">
                By Department
              </h3>
              <div className="mt-3 space-y-2 text-xs">
                {analytics.bookingsByDepartment.length === 0 ? (
                  <p className="text-slate-400">No data</p>
                ) : (
                  analytics.bookingsByDepartment.map((d) => (
                    <div
                      key={d.department}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2"
                    >
                      <span className="font-medium text-slate-700">
                        {d.department}
                      </span>
                      <span className="font-bold text-slate-900">{d.count}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card">
              <h3 className="text-sm font-semibold text-slate-900">
                Top Organizers
              </h3>
              <div className="mt-3 space-y-2 text-xs">
                {analytics.topOrganizers.length === 0 ? (
                  <p className="text-slate-400">No data</p>
                ) : (
                  analytics.topOrganizers.map((u) => (
                    <div
                      key={u.userName}
                      className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2"
                    >
                      <span className="font-medium text-slate-700">
                        {u.userName}
                      </span>
                      <span className="font-bold text-indigo-700">
                        {u.bookings}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Booking Policy Configuration */}
        <div className="lg:col-span-5">
          <form
            onSubmit={handleSavePolicy}
            className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-card"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-4">
              <Settings className="h-5 w-5 text-indigo-600" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Booking Policies
                </h2>
                <p className="text-xs text-slate-500">
                  Enforced automatically on all new reservations
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Min Duration (min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={policy.minBookingDurationMinutes ?? 15}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        minBookingDurationMinutes: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Max Duration (min)
                  </label>
                  <input
                    type="number"
                    min={15}
                    max={1440}
                    value={policy.maxBookingDurationMinutes}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maxBookingDurationMinutes: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Max Daily Hours / Employee
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={24}
                    value={policy.maxDailyBookingHoursPerEmployee ?? 8}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maxDailyBookingHoursPerEmployee: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Max Recurring Count
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={60}
                    value={policy.maxRecurringOccurrences ?? 30}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maxRecurringOccurrences: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Advance Window (days)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={policy.maxAdvanceBookingDays}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maxAdvanceBookingDays: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Max Active / Employee
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    value={policy.maxActiveBookingsPerUser}
                    onChange={(e) =>
                      setPolicy({
                        ...policy,
                        maxActiveBookingsPerUser: e.target.value,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Working Hours Start
                  </label>
                  <input
                    type="time"
                    value={policy.workingHoursStart}
                    onChange={(e) =>
                      setPolicy({ ...policy, workingHoursStart: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Working Hours End
                  </label>
                  <input
                    type="time"
                    value={
                      policy.workingHoursEnd === '24:00'
                        ? '23:59'
                        : policy.workingHoursEnd
                    }
                    onChange={(e) =>
                      setPolicy({ ...policy, workingHoursEnd: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Require Approval for High/Urgent Priority
                  </p>
                  <p className="text-slate-500">
                    Route High or Urgent bookings to Manager review
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(policy.requireApprovalForHighPriority)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      requireApprovalForHighPriority: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Allow Recurring Bookings
                  </p>
                  <p className="text-slate-500">
                    Allow Daily, Weekly, and Monthly meeting series
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={policy.allowRecurringBookings !== false}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      allowRecurringBookings: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Require Manager Approval
                  </p>
                  <p className="text-slate-500">
                    Employee requests enter Pending state until approved
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(policy.requireApprovalForBookings)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      requireApprovalForBookings: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Require Approval for High/Urgent Priority
                  </p>
                  <p className="text-slate-500">
                    Route High or Urgent bookings to Manager review
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(policy.requireApprovalForHighPriority)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      requireApprovalForHighPriority: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Allow Recurring Bookings
                  </p>
                  <p className="text-slate-500">
                    Allow Daily, Weekly, and Monthly meeting series
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={policy.allowRecurringBookings !== false}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      allowRecurringBookings: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 p-3 text-xs">
                <div>
                  <p className="font-semibold text-slate-800">
                    Allow Same-Day Bookings
                  </p>
                  <p className="text-slate-500">
                    Permit reservations for today&apos;s upcoming slots
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(policy.allowSameDayBooking)}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      allowSameDayBooking: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded accent-indigo-600"
                />
              </label>
            </div>

            <div className="mt-6 flex justify-end border-t border-slate-100 pt-4">
              <button
                type="submit"
                disabled={savingPolicy}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
              >
                {savingPolicy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Policies
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

