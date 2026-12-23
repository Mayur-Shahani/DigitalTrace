import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Save, Settings } from 'lucide-react';
import {
    getAdminSystemSettings,
    saveAdminSystemSettings
} from '../services/adminService';

const DEFAULT_SETTINGS = {
    appName: 'DigitalTrace',
    appDescription: 'Digital Footprint Analytics',
    allowRegistrations: true,
    maxUploadSizeMb: 4,
    maxUploadRows: 50000,
    sessionDurationHours: 24,
    loginAttemptLimit: 5
};

function AdminSystemSettings() {
    const [settings, setSettings] = useState(DEFAULT_SETTINGS);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [configured, setConfigured] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        let cancelled = false;

        const loadSettings = async () => {
            try {
                const response = await getAdminSystemSettings();

                if (cancelled) return;

                setSettings({ ...DEFAULT_SETTINGS, ...response.settings });
                setConfigured(Boolean(response.configured));
            } catch (loadError) {
                if (cancelled) return;
                setError(
                    loadError.response?.data?.message ||
                    'Unable to load system settings.'
                );
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        loadSettings();

        return () => {
            cancelled = true;
        };
    }, []);

    const updateField = (field, value) => {
        setSettings((current) => ({ ...current, [field]: value }));
        setError('');
        setSuccess('');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setError('');
        setSuccess('');
        setSaving(true);

        try {
            const response = await saveAdminSystemSettings(settings);
            setSettings({ ...DEFAULT_SETTINGS, ...response.settings });
            setSuccess('System settings saved successfully.');
        } catch (saveError) {
            setError(
                saveError.response?.data?.message ||
                'Unable to save system settings.'
            );
        } finally {
            setSaving(false);
        }
    };

    return (
        <section className="admin-settings-page">
            <header className="admin-page-header">
                <div>
                    <h1>System Settings</h1>
                    <p>Manage application details, registrations, uploads and security.</p>
                </div>
            </header>

            {error && (
                <div className="admin-error-message" role="alert">
                    <AlertCircle size={17} />
                    <span>{error}</span>
                </div>
            )}

            {success && (
                <div className="admin-settings-success" role="status">
                    <CheckCircle2 size={17} />
                    <span>{success}</span>
                </div>
            )}

            {!configured && !loading && (
                <div className="admin-settings-warning" role="alert">
                    <AlertCircle size={18} />
                    <div>
                        <strong>Database setup required</strong>
                        <p>
                            The system settings database migration has not been applied.
                            You can view the default values, but saving is unavailable
                            until the database setup is completed.
                        </p>
                    </div>
                </div>
            )}

            {loading ? (
                <section className="admin-status-panel">
                    <p className="admin-status-message">Loading system settings...</p>
                </section>
            ) : (
                <form className="admin-status-panel admin-settings-form" onSubmit={handleSubmit}>
                    <div className="admin-status-panel-heading">
                        <div>
                            <h2><Settings size={19} /> General Settings</h2>
                            <p>Set the name and description displayed for the application.</p>
                        </div>
                    </div>

                    <div className="admin-settings-grid">
                        <label className="admin-settings-field">
                            <span>Application name</span>
                            <input
                                value={settings.appName}
                                maxLength={60}
                                required
                                onChange={(event) => updateField('appName', event.target.value)}
                            />
                            <small>Maximum 60 characters.</small>
                        </label>

                        <label className="admin-settings-field">
                            <span>Application description</span>
                            <input
                                value={settings.appDescription}
                                maxLength={160}
                                required
                                onChange={(event) => updateField('appDescription', event.target.value)}
                            />
                            <small>Maximum 160 characters.</small>
                        </label>
                    </div>

                    <section className="admin-settings-section">
                        <div className="admin-status-panel-heading">
                            <div>
                                <h2>User Management</h2>
                                <p>Choose whether new users can create accounts.</p>
                            </div>
                        </div>

                        <label className="admin-settings-toggle">
                            <span>
                                <strong>Allow new registrations</strong>
                                <small>
                                    When disabled, visitors cannot create new accounts.
                                    Existing accounts are not affected.
                                </small>
                            </span>
                            <input
                                type="checkbox"
                                checked={settings.allowRegistrations}
                                onChange={(event) => updateField('allowRegistrations', event.target.checked)}
                            />
                        </label>
                    </section>

                    <section className="admin-settings-section">
                        <div className="admin-status-panel-heading">
                            <div>
                                <h2>Upload Settings</h2>
                                <p>Set the limits for browser history CSV uploads.</p>
                            </div>
                        </div>

                        <div className="admin-settings-grid">
                            <label className="admin-settings-field">
                                <span>Maximum file size (MB)</span>
                                <input
                                    type="number"
                                    min="1"
                                    max="20"
                                    step="1"
                                    value={settings.maxUploadSizeMb}
                                    required
                                    onChange={(event) => updateField('maxUploadSizeMb', Number(event.target.value))}
                                />
                                <small>Allowed range: 1 to 20 MB.</small>
                            </label>

                            <label className="admin-settings-field">
                                <span>Maximum records per upload</span>
                                <input
                                    type="number"
                                    min="1000"
                                    max="100000"
                                    step="1"
                                    value={settings.maxUploadRows}
                                    required
                                    onChange={(event) => updateField('maxUploadRows', Number(event.target.value))}
                                />
                                <small>Allowed range: 1,000 to 100,000 records.</small>
                            </label>
                        </div>

                        <div className="admin-settings-fixed">
                            <strong>Supported file format</strong>
                            <span>CSV only</span>
                            <small>The supported format is fixed and cannot be changed here.</small>
                        </div>
                    </section>

                    <section className="admin-settings-section">
                        <div className="admin-status-panel-heading">
                            <div>
                                <h2>Security</h2>
                                <p>Control session duration and failed login attempts.</p>
                            </div>
                        </div>

                        <div className="admin-settings-grid">
                            <label className="admin-settings-field">
                                <span>Session duration (hours)</span>
                                <input
                                    type="number"
                                    min="1"
                                    max="168"
                                    step="1"
                                    value={settings.sessionDurationHours}
                                    required
                                    onChange={(event) => updateField('sessionDurationHours', Number(event.target.value))}
                                />
                                <small>Applies to new logins. Allowed range: 1 to 168 hours.</small>
                            </label>

                            <label className="admin-settings-field">
                                <span>Maximum login attempts</span>
                                <input
                                    type="number"
                                    min="3"
                                    max="20"
                                    step="1"
                                    value={settings.loginAttemptLimit}
                                    required
                                    onChange={(event) => updateField('loginAttemptLimit', Number(event.target.value))}
                                />
                                <small>Allowed range: 3 to 20 attempts.</small>
                            </label>
                        </div>

                        <div className="admin-settings-fixed">
                            <strong>Login attempt time window</strong>
                            <span>15 minutes</span>
                            <small>This security window is fixed and is not configurable.</small>
                        </div>
                    </section>

                    <div className="admin-settings-footer">
                        <p>Changes are recorded in Admin Activity when successfully saved.</p>
                        <button
                            type="submit"
                            className="admin-announcement-save"
                            disabled={saving || !configured}
                        >
                            <Save size={16} />
                            {saving ? 'Saving...' : 'Save Settings'}
                        </button>
                    </div>
                </form>
            )}
        </section>
    );
}

export default AdminSystemSettings;