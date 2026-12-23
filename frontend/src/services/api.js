
import axios from 'axios';

const IMPORT_SESSION_KEYS = [
    'importBrowser',
    'importStep',
    'importResult'
];

export const AUTH_CHANGE_KEY = 'digitaltrace:auth-change';

export function clearImportSessionStorage() {
    Object.keys(sessionStorage).forEach((key) => {
        if (
            IMPORT_SESSION_KEYS.some(
                (prefix) => key === prefix || key.startsWith(`${prefix}:`)
            )
        ) {
            sessionStorage.removeItem(key);
        }
    });
}

export function clearAuthSession() {
    localStorage.removeItem('token');
    sessionStorage.removeItem('token');
    sessionStorage.removeItem('userId');
    clearImportSessionStorage();
}

export function announceAuthChange() {
    localStorage.setItem(
        AUTH_CHANGE_KEY,
        `${Date.now()}:${Math.random()}`
    );
}

const api = axios.create({
    baseURL:
        import.meta.env.VITE_API_URL ||
        (import.meta.env.PROD ? '/api' : 'http://localhost:5000/api'),
    headers: {
        'Content-Type': 'application/json'
    }
});

// Automatically attach the session-only JWT token.
api.interceptors.request.use((config) => {
    const token = sessionStorage.getItem('token');

    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }

    return config;
});

// Clear an expired session and notify other tabs.
api.interceptors.response.use(
    (response) => response,
    (error) => {
        const status = error.response?.status;
        const url = error.config?.url || '';

        if (status === 401 && !url.includes('/users/login')) {
            clearAuthSession();
            announceAuthChange();

            if (window.location.pathname !== '/login') {
                window.location.assign('/login');
            }
        }

        return Promise.reject(error);
    }
);

export default api;
