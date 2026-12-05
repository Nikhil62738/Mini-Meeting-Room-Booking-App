import api from './api';

export const adminService = {
  async getUsers(params = {}) {
    const response = await api.get('/users', { params });
    return response.data;
  },

  async getTeamMembers(params = {}) {
    const response = await api.get('/users/team', { params });
    return response.data;
  },

  async createUser(payload) {
    const response = await api.post('/users', payload);
    return response.data;
  },

  async updateUser(id, payload) {
    const response = await api.patch(`/users/${id}`, payload);
    return response.data;
  },

  async deleteUser(id) {
    const response = await api.delete(`/users/${id}`);
    return response.data;
  },

  async getPolicies() {
    const response = await api.get('/policies');
    return response.data;
  },

  async updatePolicies(payload) {
    const response = await api.put('/policies', payload);
    return response.data;
  },

  async getAnalytics() {
    const response = await api.get('/analytics');
    return response.data;
  },
};

