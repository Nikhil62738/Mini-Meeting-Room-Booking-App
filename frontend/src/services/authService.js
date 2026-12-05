import api from './api';

export const authService = {
  async register(payload) {
    const response = await api.post('/auth/register', payload);
    return response.data;
  },

  async login(payload) {
    const response = await api.post('/auth/login', payload);
    return response.data;
  },

  async logout() {
    const response = await api.post('/auth/logout');
    return response.data;
  },

  async forgotPassword(email) {
    const response = await api.post('/auth/forgot-password', { email });
    return response.data;
  },

  async resetPassword(payload) {
    const response = await api.post('/auth/reset-password', payload);
    return response.data;
  },

  async getMe() {
    const response = await api.get('/auth/me');
    return response.data;
  },

  async updateProfile(payload) {
    const response = await api.put('/auth/profile', payload);
    return response.data;
  },

  async changePassword(payload) {
    const response = await api.put('/auth/change-password', payload);
    return response.data;
  },
};

