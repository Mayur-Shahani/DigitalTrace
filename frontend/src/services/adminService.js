import api from './api';

export const getAdminOverview = async () => {
    const response = await api.get('/admin/overview');
    return response.data;
};

export const getAdminAccounts = async ({ page = 1, limit = 25, search = '' } = {}) => {
    const response = await api.get('/admin/accounts', {
        params: { page, limit, search }
    });

    return response.data;
};
export const updateAdminAccountStatus = async (id, is_active) => {
    const response = await api.patch(`/admin/accounts/${id}/status`, {
        is_active
    });

    return response.data;
};
export const getAdminUsageReports = async ({ startDate, endDate }) => {
    const response = await api.get('/admin/reports', {
        params: { startDate, endDate }
    });

    return response.data;
};

export const getAdminApplicationStatus = async () => {
    const response = await api.get('/admin/status');
    return response.data;
};

export const getAdminAnnouncements = async () => {
    const response = await api.get('/maintenance/admin');
    return response.data;
};

export const createAdminAnnouncement = async (announcement) => {
    const response = await api.post('/maintenance/admin', announcement);
    return response.data;
};

export const updateAdminAnnouncement = async (id, announcement) => {
    const response = await api.patch(`/maintenance/admin/${id}`, announcement);
    return response.data;
};
export const getAdminActivity = async ({
    action = '',
    startDate = '',
    endDate = '',
    page = 1,
    limit = 25
} = {}) => {
    const response = await api.get('/admin/activity', {
        params: { action, startDate, endDate, page, limit }
    });

    return response.data;
};
export const getAdminFeedback = async () => {
    const response = await api.get('/feedback/admin');
    return response.data;
};

export const updateAdminFeedback = async (id, update) => {
    const response = await api.patch(`/feedback/admin/${id}`, update);
    return response.data;
};

export const getAdminSystemSettings = async () => {
    const response = await api.get('/admin/settings');
    return response.data;
};

export const saveAdminSystemSettings = async (settings) => {
    const response = await api.put('/admin/settings', settings);
    return response.data;
};