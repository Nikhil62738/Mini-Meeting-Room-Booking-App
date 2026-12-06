const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const Booking = require('../models/Booking');
const { normalizeDate, formatTime12h } = require('../utils/timeUtils');

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function safeSpreadsheetText(value) {
  const text = String(value ?? '');
  return /^[\u0000-\u0020]*[=+\-@]/.test(text) ? `'${text}` : text;
}

function buildExportFilter(req) {
  const filter = {};
  if (req.user && req.user.role === 'Employee') {
    filter.userId = req.user._id;
  } else if (req.user?.role === 'Manager') {
    filter.department = req.user.department || '__NO_MANAGER_DEPARTMENT__';
  }

  if (req.query.date) {
    const normalized = normalizeDate(String(req.query.date));
    if (normalized) filter.bookingDate = normalized;
  }

  if (req.query.room && String(req.query.room).trim()) {
    filter.roomName = {
      $regex: `^${escapeRegex(String(req.query.room).trim())}$`,
      $options: 'i',
    };
  }

  if (
    req.query.approvalStatus &&
    ['Approved', 'Pending', 'Rejected', 'Cancelled'].includes(
      req.query.approvalStatus
    )
  ) {
    filter.approvalStatus = req.query.approvalStatus;
  }

  return filter;
}

/**
 * GET /api/bookings/export/excel & /api/analytics/export/excel
 */
async function exportBookingsExcel(req, res, next) {
  try {
    const filter = buildExportFilter(req);
    const docs = await Booking.find(filter).sort({
      bookingDate: 1,
      startMinutes: 1,
    });
    const bookings = docs.map((d) => d.toJSON());

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'RoomFlow Smart Meeting Room System';
    workbook.created = new Date();

    const sheet = workbook.addWorksheet('Bookings Report');
    sheet.columns = [
      { header: 'Booking ID', key: 'id', width: 26 },
      { header: 'Room Name', key: 'roomName', width: 22 },
      { header: 'Date', key: 'bookingDate', width: 14 },
      { header: 'Start Time', key: 'startTime', width: 12 },
      { header: 'End Time', key: 'endTime', width: 12 },
      { header: 'Organizer', key: 'userName', width: 22 },
      { header: 'Department', key: 'department', width: 16 },
      { header: 'Priority', key: 'priority', width: 12 },
      { header: 'Booking Status', key: 'bookingStatus', width: 16 },
      { header: 'Attendance', key: 'attendanceStatus', width: 14 },
      { header: 'Checked-In At', key: 'checkedInAt', width: 22 },
      { header: 'Purpose', key: 'purpose', width: 28 },
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF4F46E5' },
    };

    for (const b of bookings) {
      sheet.addRow({
        id: b.id,
        roomName: safeSpreadsheetText(b.roomName),
        bookingDate: b.bookingDate,
        startTime: formatTime12h(b.startTime),
        endTime: formatTime12h(b.endTime),
        userName: safeSpreadsheetText(b.userName),
        department: b.department || 'General',
        priority: b.priority || 'Normal',
        bookingStatus: b.bookingStatus,
        attendanceStatus: b.attendanceStatus || 'Pending',
        checkedInAt: b.checkedInAt
          ? new Date(b.checkedInAt).toISOString()
          : '—',
        purpose: safeSpreadsheetText(b.purpose || 'No purpose'),
      });
    }

    // Second sheet: Room Utilization Summary
    const summarySheet = workbook.addWorksheet('Room Utilization');
    summarySheet.columns = [
      { header: 'Room Name', key: 'roomName', width: 24 },
      { header: 'Total Bookings', key: 'count', width: 16 },
      { header: 'Total Hours', key: 'hours', width: 16 },
      { header: 'Checked-In Count', key: 'checkedIn', width: 18 },
    ];
    summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    summarySheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };

    const roomMap = new Map();
    for (const b of bookings) {
      const current = roomMap.get(b.roomName) || {
        roomName: safeSpreadsheetText(b.roomName),
        count: 0,
        minutes: 0,
        checkedIn: 0,
      };
      current.count += 1;
      current.minutes += b.endMinutes - b.startMinutes;
      if (b.checkedInAt || b.attendanceStatus === 'Checked-In' || b.attendanceStatus === 'Completed') {
        current.checkedIn += 1;
      }
      roomMap.set(b.roomName, current);
    }

    for (const item of roomMap.values()) {
      summarySheet.addRow({
        roomName: safeSpreadsheetText(item.roomName),
        count: item.count,
        hours: Number((item.minutes / 60).toFixed(2)),
        checkedIn: item.checkedIn,
      });
    }

    const buffer = await workbook.xlsx.writeBuffer();

    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="roomflow-bookings-report.xlsx"'
    );
    return res.status(200).send(Buffer.from(buffer));
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/bookings/export/pdf & /api/analytics/export/pdf
 */
async function exportBookingsPdf(req, res, next) {
  try {
    const filter = buildExportFilter(req);
    const docs = await Booking.find(filter).sort({
      bookingDate: 1,
      startMinutes: 1,
    });
    const bookings = docs.map((d) => d.toJSON());

    const doc = new PDFDocument({ margin: 40, size: 'A4', compress: false });
    const chunks = [];

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => {
      const pdfBuffer = Buffer.concat(chunks);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="roomflow-bookings-report.pdf"'
      );
      res.status(200).send(pdfBuffer);
    });
    doc.on('error', (err) => next(err));

    doc
      .fontSize(18)
      .fillColor('#4F46E5')
      .text('RoomFlow — Meeting Room Bookings Report');
    doc
      .fontSize(10)
      .fillColor('#64748B')
      .text(
        `Generated: ${new Date().toISOString()} | Total Records: ${bookings.length}`
      );
    doc.moveDown(1);

    if (bookings.length === 0) {
      doc
        .fontSize(12)
        .fillColor('#334155')
        .text('No booking records match the selected criteria.');
    } else {
      bookings.forEach((b, idx) => {
        if (doc.y > 740) doc.addPage();
        doc
          .fontSize(11)
          .fillColor('#0F172A')
          .text(
            `${idx + 1}. ${b.roomName} | ${b.bookingDate} | ${formatTime12h(
              b.startTime
            )} - ${formatTime12h(b.endTime)}`
          );
        doc
          .fontSize(9)
          .fillColor('#475569')
          .text(
            `   Organizer: ${b.userName} (${b.department || 'General'}) | Priority: ${
              b.priority || 'Normal'
            } | Status: ${b.bookingStatus} | Attendance: ${
              b.attendanceStatus || 'Pending'
            }`
          );
        if (b.purpose) {
          doc.text(`   Purpose: ${b.purpose}`);
        }
        doc.moveDown(0.5);
      });
    }

    doc.end();
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  exportBookingsExcel,
  exportBookingsPdf,
};

