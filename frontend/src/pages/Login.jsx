import { useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';

import {
    Activity,
    ArrowRight,
    CheckCircle2,
    Eye,
    EyeOff,
    LockKeyhole,
    Mail,
    ShieldCheck,
    Sparkles
} from 'lucide-react';

import {
    loginUser,
    requestPasswordResetOtp,
    verifyPasswordResetOtp,
    resetPassword
} from '../services/authService';
import { announceAuthChange } from '../services/api';

function Login() {
    const navigate = useNavigate();
    const location = useLocation();

    const [formData, setFormData] = useState({
        email: '',
        password: ''
    });

    const [showPassword, setShowPassword] = useState(false);
    const [fieldErrors, setFieldErrors] = useState({});
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [authStep, setAuthStep] = useState('login');
    const [resetEmail, setResetEmail] = useState('');
    const [otp, setOtp] = useState('');
    const [resetToken, setResetToken] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [resetMessage, setResetMessage] = useState('');

    const handleChange = (event) => {
        const { name, value } = event.target;

        setFormData((current) => ({
            ...current,
            [name]: value
        }));

        setFieldErrors((current) => ({
            ...current,
            [name]: ''
        }));
    };

    const validate = () => {
        const errors = {};
        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!formData.email.trim()) {
            errors.email = 'Email is required.';
        } else if (!emailPattern.test(formData.email.trim())) {
            errors.email = 'Enter a valid email address.';
        }

        if (!formData.password) {
            errors.password = 'Password is required.';
        }

        setFieldErrors(errors);

        return Object.keys(errors).length === 0;
    };

    const handleForgotPassword = () => {
        setAuthStep('request');
        setResetEmail(formData.email.trim());
        setError('');
        setResetMessage('');
        setFieldErrors({});
    };

    const handleRequestOtp = async (event) => {
        event.preventDefault();
        setError('');
        setResetMessage('');

        const email = resetEmail.trim();

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            setError('Enter a valid email address.');
            return;
        }

        setLoading(true);
        try {
            const response = await requestPasswordResetOtp({ email });
            setResetEmail(email);
            setResetMessage(
                response.message ||
                'If an account exists for this email, password reset instructions will be sent.'
            );
            setOtp('');
            setAuthStep('verify');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to process the request. Please try again.'
            );
        } finally {
            setLoading(false);
        }
    };

    const handleVerifyOtp = async (event) => {
        event.preventDefault();
        setError('');
        setResetMessage('');

        if (!/^\d{6}$/.test(otp)) {
            setError('Enter the 6-digit verification code.');
            return;
        }

        setLoading(true);
        try {
            const response = await verifyPasswordResetOtp({
                email: resetEmail,
                otp
            });

            if (!response.resetToken) {
                throw new Error('Verification response did not contain a reset token.');
            }

            setResetToken(response.resetToken);
            setAuthStep('reset');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Invalid or expired verification code.'
            );
        } finally {
            setLoading(false);
        }
    };

    const handleResetPassword = async (event) => {
        event.preventDefault();
        setError('');
        setResetMessage('');

        if (newPassword.length < 8) {
            setError('Password must contain at least 8 characters.');
            return;
        }
        if (!/[A-Z]/.test(newPassword)) {
            setError('Password must contain at least one uppercase letter.');
            return;
        }
        if (!/[a-z]/.test(newPassword)) {
            setError('Password must contain at least one lowercase letter.');
            return;
        }
        if (!/[0-9]/.test(newPassword)) {
            setError('Password must contain at least one number.');
            return;
        }
        if (newPassword !== confirmPassword) {
            setError('Passwords do not match.');
            return;
        }

        setLoading(true);
        try {
            const response = await resetPassword({
                resetToken,
                password: newPassword,
                confirmPassword
            });

            setFormData((current) => ({
                ...current,
                email: resetEmail,
                password: ''
            }));
            setResetToken('');
            setOtp('');
            setNewPassword('');
            setConfirmPassword('');
            setResetMessage(
                response.message ||
                'Password reset successful. Please log in with your new password.'
            );
            setAuthStep('login');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to reset your password. Please try again.'
            );
        } finally {
            setLoading(false);
        }
    };
    const handleSubmit = async (event) => {
        event.preventDefault();
        setError('');

        if (!validate()) {
            return;
        }

        setLoading(true);

        try {
            const response = await loginUser({
                email: formData.email.trim(),
                password: formData.password
            });

            if (!response.token) {
                throw new Error('Login response did not contain a token.');
            }

            localStorage.removeItem('token');
            sessionStorage.setItem('token', response.token);
            if (response.user?.id) {
                sessionStorage.setItem('userId', String(response.user.id));
            }
            announceAuthChange();

            navigate(response.user?.role === 'ADMIN' ? '/admin' : '/', { replace: true });
        } catch (err) {
            setError(
                err.response?.data?.message ||
                err.message ||
                'Login failed. Please try again.'
            );
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="auth-shell">
            <aside className="auth-visual" aria-hidden="true">
                <div className="auth-visual-grid" />

                <div className="auth-visual-brand">
                    <span className="brand-mark">
                        <ShieldCheck size={24} />
                    </span>
                    <span>
                        <strong>DigitalTrace</strong>
                        <small>Digital Footprint Analytics</small>
                    </span>
                </div>

                <div className="auth-visual-copy">
                    <span className="eyebrow">
                        <Sparkles size={14} />
                        Your data, decoded
                    </span>

                    <h1>
                        See where your
                        <span> attention goes.</span>
                    </h1>

                    <p>
                        Turn a browser-history export into clean, private
                        analytics â€” visits, habits and daily rhythms in one
                        dashboard.
                    </p>

                    <ul className="auth-benefits">
                        <li>
                            <CheckCircle2 size={17} />
                            Local CSV import, no browser extension
                        </li>
                        <li>
                            <CheckCircle2 size={17} />
                            Daily, weekly and hourly patterns
                        </li>
                        <li>
                            <CheckCircle2 size={17} />
                            Your history stays tied to your account
                        </li>
                    </ul>
                </div>

                <div className="auth-visual-card">
                    <div className="auth-visual-card-head">
                        <Activity size={17} />
                        <span>Weekly activity</span>
                    </div>

                    <div className="auth-bars">
                        {[38, 62, 45, 78, 56, 88, 70].map((height, index) => (
                            <span
                                key={index}
                                style={{ height: `${height}%` }}
                            />
                        ))}
                    </div>

                    <div className="auth-visual-card-foot">
                        <span>Mon</span>
                        <span>Sun</span>
                    </div>
                </div>

                <p className="auth-visual-footnote">
                    <LockKeyhole size={14} />
                    Private by design. You control every upload.
                </p>
            </aside>

            <main className="auth-panel">
                <div className="auth-form-card">
                    <div className="auth-form-head">
                        <span className="auth-mobile-brand">
                            <ShieldCheck size={22} />
                            DigitalTrace
                        </span>

                        <h2>
    {authStep === 'login' && 'Welcome back'}
    {authStep === 'request' && 'Forgot password?'}
    {authStep === 'verify' && 'Verify your email'}
    {authStep === 'reset' && 'Create new password'}
</h2>
                        <p>
    {authStep === 'login' && 'Sign in to continue to your dashboard.'}
    {authStep === 'request' && 'Enter your registered email to request a reset code.'}
    {authStep === 'verify' && 'Enter the 6-digit code sent to your email address.'}
    {authStep === 'reset' && 'Choose a new password for your account.'}
</p>
                    </div>

                    {authStep === 'login' && location.state?.message && (
                        <div className="success-message">
                            <CheckCircle2 size={18} />
                            <span>{location.state.message}</span>
                        </div>
                    )}

                    {resetMessage && (
                        <div className="success-message" role="status">
                            <CheckCircle2 size={18} />
                            <span>{resetMessage}</span>
                        </div>
                    )}

                    {error && (
                        <div className="error-message" role="alert">
                            {error}
                        </div>
                    )}

                    {authStep === 'login' && (
                        <form onSubmit={handleSubmit} noValidate>
                        <div className="form-field">
                            <label htmlFor="login-email">Email address</label>

                            <div className={`input-shell ${fieldErrors.email ? 'has-error' : ''}`}>
                                <Mail size={17} />
                                <input
                                    id="login-email"
                                    type="email"
                                    name="email"
                                    autoComplete="email"
                                    placeholder="you@example.com"
                                    value={formData.email}
                                    onChange={handleChange}
                                    aria-invalid={Boolean(fieldErrors.email)}
                                />
                            </div>

                            {fieldErrors.email && (
                                <span className="field-error">{fieldErrors.email}</span>
                            )}
                        </div>

                        <div className="form-field">
                            <label htmlFor="login-password">Password</label>

                            <div className={`input-shell ${fieldErrors.password ? 'has-error' : ''}`}>
                                <LockKeyhole size={17} />
                                <input
                                    id="login-password"
                                    type={showPassword ? 'text' : 'password'}
                                    name="password"
                                    autoComplete="current-password"
                                    placeholder="Enter your password"
                                    value={formData.password}
                                    onChange={handleChange}
                                    aria-invalid={Boolean(fieldErrors.password)}
                                />

                                <button
                                    type="button"
                                    className="input-action"
                                    onClick={() => setShowPassword((value) => !value)}
                                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                                >
                                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                                </button>
                            </div>

                            {fieldErrors.password && (
                                <span className="field-error">{fieldErrors.password}</span>
                            )}
                        </div>

                        <div className="auth-row">

                            <span className="auth-helper">Session expires in 1 day</span>
                            <button
                                type="button"
                                className="auth-text-button"
                                onClick={handleForgotPassword}
                            >
                                Forgot Password?
                            </button>
                        </div>

                        <button
                            type="submit"
                            className="auth-submit"
                            disabled={loading}
                        >
                            {loading ? (
                                <>
                                    <span className="button-spinner" />
                                    Signing in…
                                </>
                            ) : (
                                <>
                                    Sign in
                                    <ArrowRight size={17} />
                                </>
                            )}
                        </button>
                                    </form>
                    )}

                    {authStep === 'request' && (
                        <form onSubmit={handleRequestOtp} noValidate>
                            <div className="form-field">
                                <label htmlFor="reset-email">Email address</label>
                                <div className="input-shell">
                                    <Mail size={17} />
                                    <input
                                        id="reset-email"
                                        type="email"
                                        autoComplete="email"
                                        placeholder="you@example.com"
                                        value={resetEmail}
                                        onChange={(event) => setResetEmail(event.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                className="auth-submit"
                                disabled={loading}
                            >
                                {loading ? 'Sending code...' : 'Send verification code'}
                            </button>

                            <p className="auth-switch">
                                <button
                                    type="button"
                                    className="auth-text-button"
                                    onClick={() => {
                                        setAuthStep('login');
                                        setError('');
                                        setResetMessage('');
                                    }}
                                >
                                    Back to login
                                </button>
                            </p>
                        </form>
                    )}
                    <p className="auth-switch">
                                {authStep === 'verify' && (
                        <form onSubmit={handleVerifyOtp} noValidate>
                            <div className="form-field">
                                <label htmlFor="reset-otp">Verification code</label>
                                <div className="input-shell">
                                    <ShieldCheck size={17} />
                                    <input
                                        id="reset-otp"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="one-time-code"
                                        placeholder="Enter 6-digit code"
                                        maxLength={6}
                                        value={otp}
                                        onChange={(event) => setOtp(
                                            event.target.value.replace(/\D/g, '').slice(0, 6)
                                        )}
                                        required
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                className="auth-submit"
                                disabled={loading}
                            >
                                {loading ? 'Verifying...' : 'Verify code'}
                            </button>

                            <p className="auth-switch">
                                Didn't receive a code?{' '}
                                <button
                                    type="button"
                                    className="auth-text-button"
                                    disabled={loading}
                                    onClick={handleRequestOtp}
                                >
                                    Resend code
                                </button>
                            </p>

                            <p className="auth-switch">
                                <button
                                    type="button"
                                    className="auth-text-button"
                                    onClick={() => {
                                        setAuthStep('request');
                                        setOtp('');
                                        setError('');
                                        setResetMessage('');
                                    }}
                                >
                                    Change email address
                                </button>
                            </p>
                        </form>
                    )}
                    {authStep === 'reset' && (
                        <form onSubmit={handleResetPassword} noValidate>
                            <div className="form-field">
                                <label htmlFor="new-password">New password</label>
                                <div className="input-shell">
                                    <LockKeyhole size={17} />
                                    <input
                                        id="new-password"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder="Enter new password"
                                        value={newPassword}
                                        onChange={(event) => setNewPassword(event.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            <div className="form-field">
                                <label htmlFor="confirm-new-password">Confirm new password</label>
                                <div className="input-shell">
                                    <LockKeyhole size={17} />
                                    <input
                                        id="confirm-new-password"
                                        type="password"
                                        autoComplete="new-password"
                                        placeholder="Confirm new password"
                                        value={confirmPassword}
                                        onChange={(event) => setConfirmPassword(event.target.value)}
                                        required
                                    />
                                </div>
                            </div>

                            <button
                                type="submit"
                                className="auth-submit"
                                disabled={loading}
                            >
                                {loading ? 'Updating password...' : 'Reset password'}
                            </button>

                            <p className="auth-switch">
                                <button
                                    type="button"
                                    className="auth-text-button"
                                    onClick={() => {
                                        setAuthStep('login');
                                        setResetToken('');
                                        setOtp('');
                                        setNewPassword('');
                                        setConfirmPassword('');
                                        setError('');
                                        setResetMessage('');
                                    }}
                                >
                                    Back to login
                                </button>
                            </p>
                        </form>
                    )}
            New to DigitalTrace? <Link to="/register">Create an account</Link>
                    </p>

                    <p className="auth-legal">
                        By signing in you agree to keep your exported history private.
                    </p>
                </div>
            </main>
        </div>
    );
}

export default Login;
