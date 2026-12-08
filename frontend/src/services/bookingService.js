import api from './api';

export const bookingService = {
  async getRooms(options = {}) {
    // Support both legacy string date arg and object filter arg
    const params =
      typeof options === 'string'
        ? options
          ? { date: options }
          : {}
        : { ...options };

    if (Array.isArray(params.facilities)) {
      if (params.facilities.length > 0) {
        params.facilities = params.facilities.join(',');
      } else {
        delete params.facilities;
      }
    }

    const response = await api.get('/rooms', { params });
    return response.data;
  },

  async getRoomById(id) {
    const response = await api.get(`/rooms/${id}`);
    return response.data;
  },

  async createRoom(payload) {
    const response = await api.post('/rooms', payload);
    return response.data;
  },

  async updateRoom(id, payload) {
    const response = await api.put(`/rooms/${id}`, payload);
    return response.data;
  },

  async updateRoomStatus(id, payload) {
    const response = await api.patch(`/rooms/${id}/status`, payload);
    return response.data;
  },

  async deleteRoom(id, force = false) {
    const response = await api.delete(`/rooms/${id}`, {
      params: force ? { force: 'true' } : {},
    });
    return response.data;
  },

  async getBookings(filters = {}) {
    const params = {};
    if (filters.availability) params.availability = 'true';
    if (filters.date) params.date = filters.date;
    if (filters.room) params.room = filters.room;
    if (filters.user && filters.user.trim()) params.user = filters.user.trim();
    if (filters.approvalStatus) params.approvalStatus = filters.approvalStatus;
    if (filters.status) params.status = filters.status;
    if (filters.priority) params.priority = filters.priority;
    if (filters.department) params.department = filters.department;
    if (filters.mine) params.mine = 'true';
    if (filters.page) params.page = filters.page;
    if (filters.limit) params.limit = filters.limit;
    const response = await api.get('/bookings', { params });
    return response.data;
  },

  async getMyBookings() {
    const response = await api.get('/bookings/my');
    return response.data;
  },

  async getMyInvitations() {
    const response = await api.get('/bookings/invitations');
    return response.data;
  },

  async respondToInvitation(id, status) {
    const response = await api.patch(`/bookings/invitations/${id}`, { status });
    return response.data;
  },

  async getTeamBookings(filters = {}) {
    const response = await api.get('/bookings/team', { params: filters });
    return response.data;
  },

  async getBookingById(id) {
    const response = await api.get(`/bookings/${id}`);
    return response.data;
  },

  async createBooking(payload) {
    const response = await api.post('/bookings', payload);
    return response.data;
  },

  async updateBooking(id, payload) {
    const response = await api.patch(`/bookings/${id}`, payload);
    return response.data;
  },

  async approveBooking(id) {
    const response = await api.patch(`/bookings/${id}/approve`);
    return response.data;
  },

  async rejectBooking(id, reason) {
    const response = await api.patch(`/bookings/${id}/reject`, { reason });
    return response.data;
  },

  async cancelBookingWithReason(id, reason) {
    const response = await api.patch(`/bookings/${id}/cancel`, { reason });
    return response.data;
  },

  async getBookingHistory(filters = {}) {
    const params = {};
    if (filters.room) params.room = filters.room;
    if (filters.action) params.action = filters.action;
    if (filters.date) params.date = filters.date;
    if (filters.page) params.page = filters.page;
    if (filters.limit) params.limit = filters.limit;
    const response = await api.get('/bookings/history', { params });
    return response.data;
  },

  async getBookingQrToken(id, attendeeId = null) {
    const response = await api.get(`/bookings/${id}/qr`, { params: attendeeId ? { attendeeId } : {} });
    return response.data;
  },

  async verifyBookingQr(token) {
    const response = await api.post('/bookings/verify-qr', { token });
    return response.data;
  },

  async completeBooking(id) {
    const response = await api.patch(`/bookings/${id}/complete`);
    return response.data;
  },

  async getAttendanceReport(filters = {}) {
    const response = await api.get('/bookings/attendance', { params: filters });
    return response.data;
  },

  async downloadExport(format, filters = {}) {
    const endpoint =
      format === 'pdf' ? '/bookings/export/pdf' : '/bookings/export/excel';
    const response = await api.get(endpoint, {
      params: filters,
      responseType: 'blob',
    });
    const ext = format === 'pdf' ? 'pdf' : 'xlsx';
    const blobUrl = window.URL.createObjectURL(new Blob([response.data]));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.setAttribute('download', `roomflow-bookings-report.${ext}`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(blobUrl);
  },

  async getSingleBookingHistory(id) {
    const response = await api.get(`/bookings/${id}/history`);
    return response.data;
  },

  async auditScheduleOverlaps() {
    const response = await api.get('/bookings/audit-overlaps');
    return response.data;
  },

  async getVideoMeetingRoom(meetingRoomId) {
    const response = await api.get(`/bookings/meeting/${meetingRoomId}`);
    return response.data;
  },

  async cancelBooking(id, reason) {
    if (reason) {
      return this.cancelBookingWithReason(id, reason);
    }
    const response = await api.delete(`/bookings/${id}`);
    return response.data;
  },
};
