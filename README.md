# Meeting Room Booking System

A full-stack web application built using the MERN stack that simplifies meeting room reservations and management. Users can book meeting rooms, check availability, view existing reservations, and manage their bookings through an intuitive interface.

## 🚀 Features

- **Room Booking:** Book meeting rooms by selecting a room, date, start time, end time, and user details.
- **Availability Checking:** View existing bookings and check room availability.
- **Conflict Prevention:** Automatically prevents overlapping bookings for the same room and time slot.
- **Booking Management:** View, filter, and cancel existing reservations.
- **Date-Based Filtering:** Find bookings by date, room, or user.
- **Input Validation:** Validates booking details before submitting requests.
- **RESTful API:** Backend APIs built with Node.js and Express.js.
- **Database Integration:** Stores booking information using MongoDB.

## 🛠️ Tech Stack

### Frontend
- React.js
- Vite
- Tailwind CSS
- Axios

### Backend
- Node.js
- Express.js

### Database
- MongoDB

## 📁 Project Structure

```text
meeting-room-booking/
│
├── client/                 # React frontend
│   ├── src/
│   ├── public/
│   └── package.json
│
├── server/                 # Node.js backend
│   ├── routes/
│   ├── models/
│   ├── controllers/
│   ├── config/
│   └── package.json
│
└── README.md
```

*Note: Adjust the folder structure above to match your actual project.*

## ⚙️ Installation and Setup

### 1. Clone the Repository

```bash
git clone https://github.com/YOUR_USERNAME/YOUR_REPOSITORY.git
```

### 2. Navigate to the Project Directory

```bash
cd YOUR_REPOSITORY
```

### 3. Install Backend Dependencies

```bash
cd server
npm install
```

### 4. Configure Environment Variables

Create a `.env` file inside the `server` directory:

```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/meeting_room_booking
CORS_ORIGIN=http://localhost:5173
```

Update the MongoDB connection string if you are using MongoDB Atlas.

### 5. Start the Backend

```bash
npm run dev
```

### 6. Install Frontend Dependencies

Open another terminal:

```bash
cd client
npm install
```

### 7. Start the Frontend

```bash
npm run dev
```

Open the local URL displayed by Vite in your browser.

## 🔒 Booking Conflict Prevention

The application prevents two users from booking the same room during overlapping time slots.

The booking validation checks:

```javascript
newStart < existingEnd && newEnd > existingStart
```

If an overlapping booking exists, the API returns an HTTP `409 Conflict` response.

This allows consecutive bookings when one booking ends exactly when another begins.

## 📌 Example

| Room | Date | Start Time | End Time | Result |
|---|---|---|---|---|
| Conference Room A | 05-12-2026 | 10:00 AM | 11:00 AM | Accepted |
| Conference Room A | 05-12-2026 | 10:30 AM | 11:30 AM | Rejected |
| Conference Room A | 05-12-2026 | 11:00 AM | 12:00 PM | Accepted |

## 🔮 Future Enhancements

Potential improvements for future versions include:

- User authentication and role-based access control.
- Admin dashboard and room management.
- Manager approval workflow.
- Real-time room availability updates.
- Calendar integration.
- Email notifications and reminders.
- QR-based meeting attendance tracking.
- Booking analytics and reports.

## 🎯 Project Objective

The objective of this project is to simplify meeting room scheduling, reduce booking conflicts, improve resource utilization, and provide an efficient digital reservation system.

## 👨‍💻 Author

**Nikhil Chopade**

- GitHub: [Nikhil62738](https://github.com/Nikhil62738)
- LinkedIn: [Nikhil Chopade](https://linkedin.com/in/nikhil-chopade-b9421625b/)

---

If you find this project useful, consider giving the repository a ⭐.