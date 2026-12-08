import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarPlus,
  CalendarCheck,
  MailOpen,
  CalendarRange,
  QrCode,
  Bell,
  History,
  Building2,
  DoorOpen,
  ClipboardCheck,
  Users,
  BarChart3,
  UserCircle,
  X,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

export default function Sidebar({ isOpen, onClose }) {
  const { user, isAdmin, isManager } = useAuth();

  const workspaceLinks = [
    { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/rooms', label: 'Browse Rooms', icon: DoorOpen },
    ...(isAdmin ? [{ to: '/calendar', label: 'Calendar', icon: CalendarRange }] : []),
    { to: '/book', label: 'Book a Room', icon: CalendarPlus },
    { to: '/meeting', label: 'Video Meetings', icon: Video },
    { to: '/check-in', label: 'QR Check-In', icon: QrCode },
    { to: '/my-bookings', label: 'My Bookings', icon: CalendarCheck },
    ...(!isAdmin ? [{ to: '/my-invitations', label: 'My Invitations', icon: MailOpen }] : []),
    ...(isAdmin ? [{ to: '/history', label: 'Booking History', icon: History }] : []),
    { to: '/notifications', label: 'Notifications', icon: Bell },
  ];

  const managementLinks = [];
  if (isManager || isAdmin) {
    managementLinks.push({
      to: '/approvals',
      label: 'Team & Approvals',
      icon: ClipboardCheck,
    });
  }
  if (isAdmin) {
    managementLinks.push(
      { to: '/admin/rooms', label: 'Manage Rooms', icon: Building2 },
      { to: '/admin/users', label: 'Manage Users', icon: Users },
      { to: '/admin/analytics', label: 'Analytics & Policies', icon: BarChart3 }
    );
  }

  const renderLink = (item) => {
    const Icon = item.icon;
    return (
      <NavLink
        key={item.to}
        to={item.to}
        end={item.end}
        onClick={onClose}
        className={({ isActive }) =>
          `group flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-all duration-150 ${
            isActive
              ? 'bg-indigo-50 text-indigo-700 shadow-xs'
              : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
          }`
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              className={`h-4.5 w-4.5 transition-colors ${
                isActive
                  ? 'text-indigo-600'
                  : 'text-slate-400 group-hover:text-slate-600'
              }`}
            />
            <span>{item.label}</span>
          </>
        )}
      </NavLink>
    );
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-xs lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform duration-200 ease-in-out lg:static lg:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand */}
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <Building2 className="h-5 w-5" />
            </div>
            <div>
              <span className="text-base font-bold tracking-tight text-slate-900">
                RoomFlow
              </span>
              <span className="block text-[11px] font-medium text-slate-500">
                Smart Room Suite
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-5" aria-label="Main Navigation">
          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Workspace
            </p>
            {workspaceLinks.map(renderLink)}
          </div>

          {managementLinks.length > 0 && (
            <div className="space-y-1">
              <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {isAdmin ? 'Administration' : 'Management'}
              </p>
              {managementLinks.map(renderLink)}
            </div>
          )}

          <div className="space-y-1">
            <p className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Account
            </p>
            {renderLink({ to: '/profile', label: 'My Profile', icon: UserCircle })}
          </div>
        </nav>

        {/* Bottom badge */}
        <div className="border-t border-slate-100 p-4">
          <div className="rounded-xl bg-slate-50 p-3.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-indigo-600" />
                RBAC Active
              </span>
              {user && (
                <span className="rounded-md bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                  {user.role}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Atomic conflict locking &amp; role-based permissions enabled.
            </p>
          </div>
        </div>
      </aside>
    </>
  );
}
