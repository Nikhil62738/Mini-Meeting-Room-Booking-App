import axios from 'axios';

export const TOKEN_STORAGE_KEY = 'roomflow_token';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ||
  'https://meeting-room-booking-ht53.onrender.com/api';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach JWT bearer token on every request if present
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

/**
 * Extracts a clean, user-friendly error object from Axios errors.
 */
export function extractApiError(error) {
  if (error.response) {
    const data = error.response.data || {};
    return {
      status: error.response.status,
      message:
        data.message || 'The server could not process your request. Please try again.',
      field: data.field || null,
      conflict: data.conflict || null,
      conflicts: data.conflicts || [],
      errors: data.errors || [],
    };
  }

  if (error.request) {
    return {
      status: 0,
      message:
        'Unable to reach the server. Please check your connection and ensure the backend is running.',
      field: null,
      conflict: null,
      errors: [],
    };
  }

  return {
    status: 0,
    message: error.message || 'An unexpected error occurred.',
    field: null,
    conflict: null,
    errors: [],
  };
}

export default api;
