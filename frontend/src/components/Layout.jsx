import { useState, useEffect, useRef } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  CalendarPlus,
  LogOut,
  UserCircle,
  Radio,
  Sun,
  Moon,
  ChevronDown,
  CalendarCheck,
  Bell,
} from 'lucide-react';
import Sidebar from './Sidebar';
import NotificationBell from './NotificationBell';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { useTheme } from '../context/ThemeContext';
import { useToast } from './ToastProvider';

const pageMeta = {
  '/': {
    title: 'Dashboard',
    subtitle: 'Monitor room occupancy, upcoming schedules, and recent bookings.',
  },
  '/rooms': {
    title: 'Meeting Rooms Directory',
    subtitle: 'Browse, search, and filter rooms by capacity and facilities.',
  },
  '/calendar': {
    title: 'Interactive Room Calendar',
    subtitle: 'Day, Week, and Month views with drag-and-drop rescheduling.',
  },
  '/book': {
    title: 'Book a Meeting Room',
    subtitle: 'Select a room, inspect live time slots, and reserve your meeting.',
  },
  '/check-in': {
    title: 'QR Meeting Check-In',
    subtitle: 'Scan a meeting QR code or verify a signed check-in token.',
  },
  '/my-bookings': {
    title: 'My Bookings',
    subtitle: 'Manage, reschedule, or cancel your personal room reservations.',
  },
  '/my-invitations': {
    title: 'My Invitations',
    subtitle: 'Meetings you have been invited to attend.',
  },
  '/bookings': {
    title: 'All Bookings',
    subtitle: 'Search, filter, sort, and manage confirmed room reservations.',
  },
  '/history': {
    title: 'Booking History & Audit Trail',
    subtitle: 'Chronological log of created, rescheduled, approved, rejected, and cancelled bookings.',
  },
  '/notifications': {
    title: 'Notification History',
    subtitle: 'Review booking alerts, approvals, and meeting reminders.',
  },
  '/approvals': {
    title: 'Team & Approvals',
    subtitle: 'Review team schedules and approve or reject booking requests.',
  },
  '/admin/rooms': {
    title: 'Room Management',
    subtitle: 'Add, edit, activate/deactivate rooms, capacity, and facilities.',
  },
  '/admin/users': {
    title: 'User & Role Management',
    subtitle: 'Manage employee, manager, and administrator accounts.',
  },
  '/admin/analytics': {
    title: 'Analytics & Booking Policies',
    subtitle: 'Inspect utilization reports and configure workspace booking rules.',
  },
  '/profile': {
    title: 'Account Profile',
    subtitle: 'Update your personal information and change your password.',
  },
  '/meeting': {
    title: 'WebRTC Video Meetings',
    subtitle: 'Join real-time peer-to-peer video conferences with screen share & chat.',
  },
};

export default function Layout({ children }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const profileRef = useRef(null);

  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { socket, connected } = useSocket();
  const { isDark, toggleTheme } = useTheme();
  const toast = useToast();
  const meta = location.pathname.startsWith('/meeting')
    ? pageMeta['/meeting']
    : pageMeta[location.pathname] || pageMeta['/'];

  // Close profile dropdown on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Real-time workspace alerts when another user books or cancels a room
  useEffect(() => {
    if (!socket) return;

    const onBooked = (payload) => {
      if (payload?.booking?.userId && payload.booking.userId === user?.id) return;
      toast.info(payload.message, 'Live Room Update');
    };

    const onCancelled = (payload) => {
      toast.info(payload.message, 'Slot Freed');
    };

    const onReviewed = (payload) => {
      if (payload?.booking?.userId === user?.id) {
        toast.info(payload.message, 'Booking Status Updated');
      }
    };

    socket.on('booking:created', onBooked);
    socket.on('booking:cancelled', onCancelled);
    socket.on('booking:reviewed', onReviewed);

    return () => {
      socket.off('booking:created', onBooked);
      socket.off('booking:cancelled', onCancelled);
      socket.off('booking:reviewed', onReviewed);
    };
  }, [socket, user?.id, toast]);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    await logout();
    toast.info('You have been logged out.');
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      <Sidebar isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 sm:text-xl">
                {meta.title}
              </h1>
              <p className="hidden text-xs text-slate-500 sm:block">
                {meta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              title={
                connected ? 'Real-time updates active' : 'Reconnecting live sync...'
              }
              className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold sm:inline-flex ${
                connected
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-100 text-slate-500'
              }`}
            >
              <Radio
                className={`h-3 w-3 ${
                  connected ? 'animate-pulse text-emerald-600' : ''
                }`}
              />
              {connected ? 'Live' : 'Offline'}
            </span>

            {/* Dark / Light Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-label="Toggle color theme"
              className="rounded-xl border border-slate-200 bg-white p-2 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
            >
              {isDark ? (
                <Sun className="h-4.5 w-4.5 text-amber-400" />
              ) : (
                <Moon className="h-4.5 w-4.5" />
              )}
            </button>

            {location.pathname !== '/book' && (
              <Link
                to="/book"
                className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-all hover:bg-indigo-700 sm:text-sm"
              >
                <CalendarPlus className="h-4 w-4" />
                <span className="hidden sm:inline">Quick Book</span>
              </Link>
            )}

            <NotificationBell />

            {/* User Profile Dropdown */}
            {user && (
              <div className="relative" ref={profileRef}>
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((o) => !o)}
                  className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white py-1.5 pl-2.5 pr-2 text-left transition-colors hover:bg-slate-50"
                  aria-expanded={profileMenuOpen}
                >
                  <UserCircle className="h-5 w-5 text-indigo-600" />
                  <div className="hidden leading-tight md:block">
                    <p className="text-xs font-semibold text-slate-900">
                      {user.name}
                    </p>
                    <p className="text-[10px] font-medium text-slate-500">
                      {user.role} · {user.department}
                    </p>
                  </div>
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 z-50 mt-2 w-60 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
                    <div className="border-b border-slate-100 px-4 py-3">
                      <p className="text-xs font-semibold text-slate-900">
                        {user.name}
                      </p>
                      <p className="truncate text-[11px] text-slate-500">
                        {user.email}
                      </p>
                      <span className="mt-1.5 inline-block rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700">
                        {user.role}
                      </span>
                    </div>

                    <div className="p-1.5 text-xs">
                      <Link
                        to="/profile"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <UserCircle className="h-4 w-4 text-slate-400" />
                        Profile &amp; Password
                      </Link>
                      <Link
                        to="/my-bookings"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <CalendarCheck className="h-4 w-4 text-slate-400" />
                        My Bookings
                      </Link>
                      <Link
                        to="/notifications"
                        onClick={() => setProfileMenuOpen(false)}
                        className="flex items-center gap-2 rounded-xl px-3 py-2 font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Bell className="h-4 w-4 text-slate-400" />
                        Notifications
                      </Link>
                    </div>

                    <div className="border-t border-slate-100 p-1.5">
                      <button
                        type="button"
                        onClick={handleLogout}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                      >
                        <LogOut className="h-4 w-4" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Page Content */}
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
