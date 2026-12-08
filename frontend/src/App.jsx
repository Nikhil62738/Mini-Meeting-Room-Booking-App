import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import { ToastProvider } from './components/ToastProvider';
import { AuthProvider } from './context/AuthContext';
import { SocketProvider } from './context/SocketContext';
import { ThemeProvider } from './context/ThemeContext';
import DashboardPage from './pages/DashboardPage';
import BookRoomPage from './pages/BookRoomPage';
import BookingsPage from './pages/BookingsPage';
import CalendarPage from './pages/CalendarPage';
import QrCheckInPage from './pages/QrCheckInPage';
import NotificationsPage from './pages/NotificationsPage';
import BookingHistoryPage from './pages/BookingHistoryPage';
import RoomsCatalogPage from './pages/RoomsCatalogPage';
import MyBookingsPage from './pages/MyBookingsPage';
import MyInvitationsPage from './pages/MyInvitationsPage';
import ApprovalsPage from './pages/ApprovalsPage';
import AdminRoomsPage from './pages/AdminRoomsPage';
import AdminUsersPage from './pages/AdminUsersPage';
import AdminAnalyticsPage from './pages/AdminAnalyticsPage';
import ProfilePage from './pages/ProfilePage';
import VideoMeetingPage from './pages/VideoMeetingPage';
import LoginPage from './pages/LoginPage';
import RegisterPage from './pages/RegisterPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';

function ProtectedLayout({ allowedRoles, children }) {
  return (
    <ProtectedRoute allowedRoles={allowedRoles}>
      <Layout>{children}</Layout>
    </ProtectedRoute>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <SocketProvider>
            <BrowserRouter
              future={{
                v7_startTransition: true,
                v7_relativeSplatPath: true,
              }}
            >
            <Routes>
            {/* Public Auth Routes */}
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Authenticated Workspace Routes */}
            <Route
              path="/"
              element={
                <ProtectedLayout>
                  <DashboardPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/rooms"
              element={
                <ProtectedLayout>
                  <RoomsCatalogPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/calendar"
              element={
                <ProtectedLayout allowedRoles={['Admin']}>
                  <CalendarPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/book"
              element={
                <ProtectedLayout>
                  <BookRoomPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/check-in"
              element={
                <ProtectedLayout>
                  <QrCheckInPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/my-bookings"
              element={
                <ProtectedLayout>
                  <MyBookingsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/my-invitations"
              element={
                <ProtectedLayout>
                  <MyInvitationsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/bookings"
              element={
                <ProtectedLayout>
                  <BookingsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/history"
              element={
                <ProtectedLayout allowedRoles={['Admin']}>
                  <BookingHistoryPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/notifications"
              element={
                <ProtectedLayout>
                  <NotificationsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/profile"
              element={
                <ProtectedLayout>
                  <ProfilePage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/meeting"
              element={
                <ProtectedLayout>
                  <VideoMeetingPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/meeting/:meetingRoomId"
              element={
                <ProtectedLayout>
                  <VideoMeetingPage />
                </ProtectedLayout>
              }
            />

            {/* Manager & Admin Routes */}
            <Route
              path="/approvals"
              element={
                <ProtectedLayout allowedRoles={['Manager', 'Admin']}>
                  <ApprovalsPage />
                </ProtectedLayout>
              }
            />

            {/* Admin-Only Routes */}
            <Route
              path="/admin/rooms"
              element={
                <ProtectedLayout allowedRoles={['Admin']}>
                  <AdminRoomsPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/users"
              element={
                <ProtectedLayout allowedRoles={['Admin']}>
                  <AdminUsersPage />
                </ProtectedLayout>
              }
            />
            <Route
              path="/admin/analytics"
              element={
                <ProtectedLayout allowedRoles={['Admin']}>
                  <AdminAnalyticsPage />
                </ProtectedLayout>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </BrowserRouter>
          </SocketProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
