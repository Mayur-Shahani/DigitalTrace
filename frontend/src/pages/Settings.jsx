import { useEffect, useState } from 'react';
import { useNavigate, useOutletContext } from 'react-router-dom';

import {
    CheckCircle2,
    LogOut,
    LockKeyhole,
    Moon,
    Palette,
    Save,
    ShieldCheck,
    SlidersHorizontal,
    Sun,
    User
} from 'lucide-react';

import { getUserProfile, updateUserProfile } from '../services/authService';
import { clearAuthSession, announceAuthChange } from '../services/api';

function Settings({ theme, setTheme }) {
    const navigate = useNavigate();

    const {
        defaultPeriod,
        setDefaultPeriod,
        showRecentActivity,
        setShowRecentActivity
    } = useOutletContext();

    const [activeTab, setActiveTab] = useState('profile');
    const [profile, setProfile] = useState(null);
    const [name, setName] = useState('');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;

        const loadProfile = async () => {
            try {
                const data = await getUserProfile();

                if (!cancelled) {
                    setProfile(data);
                    setName(data.name || '');
                }
            } catch (err) {
                if (!cancelled) {
                    setError(
                        err.response?.data?.message ||
                        'Unable to load your profile.'
                    );
                }
            } finally {
                if (!cancelled) {
                    setLoading(false);
                }
            }
        };

        loadProfile();

        return () => {
            cancelled = true;
        };
    }, []);

    const handleSave = async (event) => {
        event.preventDefault();
        setMessage('');
        setError('');

        if (!name.trim()) {
            setError('Name cannot be empty.');
            return;
        }

        setSaving(true);

        try {
            const result = await updateUserProfile({ name: name.trim() });
            setProfile(result.user);
            setName(result.user.name || name.trim());
            setMessage('Profile updated successfully.');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to update your profile.'
            );
        } finally {
            setSaving(false);
        }
    };

    const handleLogout = () => {
        clearAuthSession();
        announceAuthChange();
        navigate('/login', { replace: true });
    };

    const joinedDate = profile?.created_at
        ? new Date(profile.created_at).toLocaleDateString('en-US', {
            month: 'long',
            day: 'numeric',
            year: 'numeric'
        })
        : '—';

    const tabs = [
        { id: 'profile', label: 'Profile', icon: User },
        { id: 'appearance', label: 'Appearance', icon: Palette },
        { id: 'security', label: 'Security', icon: LockKeyhole },
        { id: 'preferences', label: 'Preferences', icon: SlidersHorizontal }
    ];

    return (
        <div className="dashboard-page">
            <div className="page-header">
                <div>
                    <h1>Settings</h1>
                    <p>Manage your account and dashboard preferences.</p>
                </div>
            </div>

            <div className="settings-tabs" role="tablist" aria-label="Settings sections">
                {tabs.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        role="tab"
                        id={`settings-tab-${id}`}
                        aria-selected={activeTab === id}
                        aria-controls={`settings-panel-${id}`}
                        className={`settings-tab ${activeTab === id ? 'active' : ''}`}
                        onClick={() => {
                            setActiveTab(id);
                            setMessage('');
                            setError('');
                        }}
                    >
                        <Icon size={17} />
                        <span>{label}</span>
                    </button>
                ))}
            </div>

            {message && (
                <div className="success-message" role="status">
                    <CheckCircle2 size={18} />
                    <span>{message}</span>
                </div>
            )}

            {error && (
                <div className="error-message" role="alert">{error}</div>
            )}

            <div
                className="settings-tab-panel"
                id={`settings-panel-${activeTab}`}
                role="tabpanel"
                aria-labelledby={`settings-tab-${activeTab}`}
            >
                {activeTab === 'profile' && (
                    <section className="dashboard-panel settings-card settings-card--wide">
                        <div className="settings-icon">
                            <User size={22} />
                        </div>

                        <h2>Profile Information</h2>
                        <p>View your account details and update your display name.</p>

                        {loading ? (
                            <p>Loading profile...</p>
                        ) : profile ? (
                            <>
                                <div className="settings-profile">
                                    <div className="settings-avatar">
                                        {(profile.name || 'U').charAt(0).toUpperCase()}
                                    </div>

                                    <div className="settings-profile-meta">
                                        <strong>{profile.name || 'Unknown user'}</strong>
                                        <span>{profile.email || '—'}</span>
                                        <small>Member since {joinedDate}</small>
                                    </div>
                                </div>

                                <div className="settings-details-grid">
                                    <div className="settings-detail">
                                        <span>Login ID</span>
                                        <strong>{profile.id ?? '—'}</strong>
                                    </div>

                                    <div className="settings-detail">
                                        <span>Account role</span>
                                        <strong>{profile.role || 'USER'}</strong>
                                    </div>

                                    <div className="settings-detail">
                                        <span>Account status</span>
                                        <strong>{profile.is_active ? 'Active' : 'Inactive'}</strong>
                                    </div>

                                    <div className="settings-detail">
                                        <span>Membership date</span>
                                        <strong>{joinedDate}</strong>
                                    </div>
                                </div>
                            </>
                        ) : (
                            <p>Profile information is unavailable.</p>
                        )}

                        <form className="settings-form" onSubmit={handleSave}>
                            <label htmlFor="settings-name">Display name</label>

                            <div className="settings-inline">
                                <input
                                    id="settings-name"
                                    type="text"
                                    value={name}
                                    maxLength={100}
                                    onChange={(event) => setName(event.target.value)}
                                    disabled={loading || saving || !profile}
                                />

                                <button
                                    type="submit"
                                    className="primary-button"
                                    disabled={loading || saving || !profile || !name.trim()}
                                >
                                    <Save size={15} />
                                    {saving ? 'Saving...' : 'Save'}
                                </button>
                            </div>
                        </form>
                    </section>
                )}

                {activeTab === 'appearance' && (
                    <section className="dashboard-panel settings-card settings-card--wide">
                        <div className="settings-icon">
                            <Palette size={22} />
                        </div>

                        <h2>Appearance</h2>
                        <p>Choose the theme used across your DigitalTrace dashboard.</p>

                        <div className="theme-options">
                            <button
                                type="button"
                                className={`theme-option ${theme === 'dark' ? 'active' : ''}`}
                                onClick={() => setTheme('dark')}
                                aria-pressed={theme === 'dark'}
                            >
                                <Moon size={18} />
                                <span>Dark Theme</span>
                            </button>

                            <button
                                type="button"
                                className={`theme-option ${theme === 'light' ? 'active' : ''}`}
                                onClick={() => setTheme('light')}
                                aria-pressed={theme === 'light'}
                            >
                                <Sun size={18} />
                                <span>Light Theme</span>
                            </button>
                        </div>

                        <span className="settings-status">
                            Current theme: {theme === 'dark' ? 'Dark' : 'Light'}
                        </span>
                    </section>
                )}

                {activeTab === 'security' && (
                    <div className="settings-grid">
                        <section className="dashboard-panel settings-card">
                            <div className="settings-icon">
                                <ShieldCheck size={22} />
                            </div>

                            <h2>Privacy and Data</h2>
                            <p>
                                Uploaded browsing records are linked to your account
                                and filtered by your user ID on every query. Deleting
                                an upload removes its history rows in the same transaction.
                            </p>
                        </section>

                        <section className="dashboard-panel settings-card">
                            <div className="settings-icon">
                                <LockKeyhole size={22} />
                            </div>

                            <h2>Account Security</h2>
                            <p>
                                Your account is authenticated using a secure login
                                session. Password changes are available through the
                                Forgot Password process on the login page.
                            </p>
                            <span className="settings-status">
                                Account status: {profile?.is_active ? 'Active' : 'Unavailable'}
                            </span>
                        </section>

                        <section className="dashboard-panel settings-card settings-card--wide">
                            <div className="settings-icon">
                                <LogOut size={22} />
                            </div>

                            <h2>Current Session</h2>
                            <p>
                                Sign out of this browser and clear your stored
                                authentication session.
                            </p>

                            <button
                                type="button"
                                className="danger-button"
                                onClick={handleLogout}
                            >
                                <LogOut size={15} />
                                Log out
                            </button>
                        </section>
                    </div>
                )}

                {activeTab === 'preferences' && (
                    <section className="dashboard-panel settings-card settings-card--wide">
                        <div className="settings-icon">
                            <SlidersHorizontal size={22} />
                        </div>

                        <h2>Dashboard Preferences</h2>
                        <p>Choose how your Dashboard looks when you open it.</p>

                        <div className="settings-preference">
                            <div className="settings-preference-copy">
                                <strong>Default date period</strong>
                                <span>
                                    Select the date period shown by default on the Dashboard.
                                </span>
                            </div>

                            <select
                                id="settings-default-period"
                                value={defaultPeriod}
                                onChange={(event) => setDefaultPeriod(event.target.value)}
                            >
                                <option value="daily">Daily</option>
                                <option value="weekly">Weekly</option>
                                <option value="monthly">Monthly</option>
                            </select>
                        </div>

                        <div className="settings-preference">
                            <div className="settings-preference-copy">
                                <strong>Recent Activity</strong>
                                <span>
                                    Show or hide the Recent Activity section on your Dashboard.
                                </span>
                            </div>

                            <label className="settings-checkbox">
                                <input
                                    type="checkbox"
                                    checked={showRecentActivity}
                                    onChange={(event) => setShowRecentActivity(event.target.checked)}
                                />
                                <span>Show Recent Activity</span>
                            </label>
                        </div>

                        <span className="settings-status">
                            Preferences are saved automatically for this account in this browser.
                        </span>
                    </section>
                )}
            </div>
        </div>
    );
}

export default Settings;
