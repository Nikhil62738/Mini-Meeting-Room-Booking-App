# Mini Meeting Room Booking App

A MERN application for reserving meeting rooms and coordinating in person and video meetings. It includes role based access for Employees, Managers, and Admins.

## Features

- Room availability calendar, booking creation, editing, cancellation, and recurring bookings.
- Conflict prevention with room and date locks, backed by MongoDB indexes.
- Employee booking limits and configurable approval rules for Managers and Admins.
- Department scoped Manager views and approval actions.
- Live booking and availability updates through Socket.IO.
- Team meeting invitations, email and SMS reminders, and six-digit email OTP password resets.
- QR check in, attendance, completion, and no show tracking.
- Booking history, Excel and PDF exports, analytics, room administration, and notifications.
- JWT authentication, role based authorization, input validation, rate limiting, and audit history.

## Technology

- Frontend: React, Vite, Tailwind CSS, Axios, Socket.IO Client
- Backend: Node.js, Express, Socket.IO, Mongoose
- Database: MongoDB
- Messaging: Brevo email/SMS APIs or compatible SMTP settings

## Repository Layout

- `frontend/` — React application
- `backend/` — Express API, Socket.IO server, MongoDB models, and services
- `docker-compose.yml` — local container setup

## Local Development

Requirements: Node.js 18 or newer and MongoDB.

1. Install dependencies in `backend/` and `frontend/` with `npm install`.
2. Create `backend/.env` using the variables below. Set `MONGODB_URI`, a long random `JWT_SECRET`, and `CORS_ORIGIN=http://localhost:5173`.
3. Start the API from `backend/` with `npm run dev`.
4. Start the frontend from `frontend/` with `npm run dev`.
5. Open the local Vite URL, normally `http://localhost:5173`.

The Vite development proxy forwards `/api` and `/socket.io` to the local backend at `http://localhost:5000`. Set the frontend environment variables if you want the local frontend to use a different API host.

## Frontend Environment

Create `frontend/.env` for local configuration, or set the same values in the frontend hosting dashboard:

```env
VITE_API_BASE_URL=https://meeting-room-booking-ht53.onrender.com/api
VITE_SOCKET_URL=https://meeting-room-booking-ht53.onrender.com
```

`VITE_API_BASE_URL` must include `/api`. `VITE_SOCKET_URL` is the backend origin without `/api`. Both values are embedded at build time, so rebuild and redeploy the frontend after changing them.

## Live Deployment

- Frontend: https://miniroombooking.netlify.app
- Backend API: https://meeting-room-booking-ht53.onrender.com

### Render backend

Create a Render Web Service for this repository with `backend` as the root directory, `npm install` as the build command, and `npm start` as the start command. Configure:

```env
NODE_ENV=production
MONGODB_URI=<MongoDB Atlas connection string>
JWT_SECRET=<long random secret>
CORS_ORIGIN=https://miniroombooking.netlify.app
FRONTEND_URL=https://miniroombooking.netlify.app
```

Set the Brevo email/SMS credentials and sender values in Render when enabling transactional messages. Keep secrets in the host's environment settings, never in source control. For Brevo SMTP on Render Free, set `BREVO_SMTP_PORT=2525`; Render blocks outbound SMTP ports 25, 465, and 587 on Free web services. A Brevo REST API key (`xkeysib-`) uses HTTPS and needs no SMTP port. The API health check is `GET /api/health`.

### Netlify frontend

Use `frontend` as the base directory, `npm run build` as the build command, and `dist` as the publish directory. Add `VITE_API_BASE_URL` and `VITE_SOCKET_URL` from the frontend section above, then trigger a new deploy.

## API Routes

All API routes are under `/api`.

### Health

| Method | Path | Access |
|---|---|---|
| GET | `/health` | Public |

### Authentication

| Method | Path | Access |
|---|---|---|
| POST | `/auth/register` | Public |
| POST | `/auth/login` | Public |
| POST | `/auth/logout` | Public |
| POST | `/auth/forgot-password` | Public |
| POST | `/auth/reset-password` | Public |
| GET | `/auth/me` | Authenticated |
| PUT | `/auth/profile` | Authenticated |
| PUT | `/auth/change-password` | Authenticated |

### Rooms

| Method | Path | Access |
|---|---|---|
| GET | `/rooms` | Public |
| GET | `/rooms/:id` | Public |
| POST | `/rooms` | Admin |
| PUT | `/rooms/:id` | Admin |
| PATCH | `/rooms/:id/status` | Admin |
| DELETE | `/rooms/:id` | Admin |

### Bookings

| Method | Path | Access |
|---|---|---|
| GET | `/bookings` | Public; Manager results are department-scoped |
| POST | `/bookings` | Public or authenticated |
| GET | `/bookings/my` | Authenticated |
| GET | `/bookings/team` | Manager or Admin; Manager results are department-scoped |
| GET | `/bookings/history` | Authenticated |
| GET | `/bookings/:id` | Owner, in-department Manager, or Admin |
| PATCH, PUT | `/bookings/:id` | Owner, in-department Manager, or Admin |
| DELETE | `/bookings/:id` | Authenticated; soft-cancels the booking |
| GET | `/bookings/:id/history` | Owner, in-department Manager, or Admin |
| GET | `/bookings/:id/qr` | Owner, in-department Manager, or Admin |
| PATCH | `/bookings/:id/cancel` | Authenticated owner, in-department Manager, or Admin |
| PATCH | `/bookings/:id/approve` | Manager or Admin; Manager is department-scoped |
| PATCH | `/bookings/:id/reject` | Manager or Admin; Manager is department-scoped |
| PATCH | `/bookings/:id/complete` | Owner, in-department Manager, or Admin |
| POST | `/bookings/verify-qr` | Authenticated |
| GET | `/bookings/meeting/:meetingRoomId` | Authorized owner, attendee, in-department Manager, or Admin |
| GET | `/bookings/attendance` | Manager or Admin; Manager results are department-scoped |
| GET | `/bookings/audit-overlaps` | Admin |
| GET | `/bookings/export/excel` | Authenticated; Employee and Manager exports are scoped |
| GET | `/bookings/export/pdf` | Authenticated; Employee and Manager exports are scoped |

### Users

| Method | Path | Access |
|---|---|---|
| GET | `/users/team` | Manager or Admin; Manager results are department-scoped |
| GET | `/users` | Admin |
| POST | `/users` | Admin |
| PATCH | `/users/:id` | Admin |
| DELETE | `/users/:id` | Admin |

### Notifications

| Method | Path | Access |
|---|---|---|
| GET | `/notifications` | Authenticated |
| PATCH | `/notifications/read-all` | Authenticated |
| PATCH | `/notifications/:id/read` | Authenticated |

### Policies

| Method | Path | Access |
|---|---|---|
| GET | `/policies` | Authenticated |
| PUT | `/policies` | Admin |

### Analytics

| Method | Path | Access |
|---|---|---|
| GET | `/analytics` | Admin |
| GET | `/analytics/export/excel` | Admin or Manager; Manager export is department-scoped |
| GET | `/analytics/export/pdf` | Admin or Manager; Manager export is department-scoped |

Protected routes require a bearer token from login. Manager booking lists and review actions are limited to their department. Booking details and individual history are available to the owner, an in department Manager, or an Admin.

## License

MIT
