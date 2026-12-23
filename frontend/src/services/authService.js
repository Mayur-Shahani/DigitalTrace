
import api from './api';

export const registerUser = async (userData) => {
    const response = await api.post('/users/register', userData);
    return response.data;
};

export const loginUser = async (userData) => {
    const response = await api.post('/users/login', userData);
    return response.data;
};

export const getAppConfig = async () => {
    const response = await api.get('/users/app-config');
    return response.data;
};
export const getUserProfile = async () => {
    const response = await api.get('/users/profile');
    return response.data;
};

export const updateUserProfile = async (data) => {
    const response = await api.patch('/users/profile', data);
    return response.data;
};


export const requestPasswordResetOtp = async ({ email }) => {
    const response = await api.post('/users/forgot-password', { email });
    return response.data;
};

export const verifyPasswordResetOtp = async ({ email, otp }) => {
    const response = await api.post('/users/verify-reset-otp', {
        email,
        otp
    });
    return response.data;
};

export const resetPassword = async ({
    resetToken,
    password,
    confirmPassword
}) => {
    const response = await api.post('/users/reset-password', {
        resetToken,
        password,
        confirmPassword
    });
    return response.data;
};
