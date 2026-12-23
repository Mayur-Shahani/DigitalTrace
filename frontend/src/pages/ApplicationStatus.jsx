import { useCallback, useEffect, useState } from 'react';
import {
    Activity,
    AlertCircle,
    CheckCircle2,
    ClipboardList,
    Megaphone,
    Pencil,
    RefreshCw,
    Save,
    X,
    XCircle
} from 'lucide-react';

import {
    getAdminApplicationStatus,
    getAdminAnnouncements,
    createAdminAnnouncement,
    updateAdminAnnouncement
} from '../services/adminService';

const EMPTY_FORM = {
    title: '',
    message: '',
    status: 'draft'
};

const STATUS_LABELS = {
    available: 'Configured',
    not_configured: 'Not configured'
};

const formatTimestamp = (value) => {
    if (!value) return 'Not published';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return 'Unknown';

    return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
    }).format(date);
};

function ApplicationStatus() {
    const [checks, setChecks] = useState([]);
    const [statusLoading, setStatusLoading] = useState(true);
    const [statusError, setStatusError] = useState('');

    const [announcements, setAnnouncements] = useState([]);
    const [announcementsLoading, setAnnouncementsLoading] = useState(true);
    const [announcementsError, setAnnouncementsError] = useState('');

    const [form, setForm] = useState(EMPTY_FORM);
    const [editingId, setEditingId] = useState(null);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);

    const loadStatus = useCallback(async () => {
        try {
            const response = await getAdminApplicationStatus();
            setChecks(response.checks ?? []);
        } catch (error) {
            setChecks([]);
            setStatusError(
                error.response?.data?.message ||
                'Unable to check application configuration.'
            );
        } finally {
            setStatusLoading(false);
        }
    }, []);

    const loadAnnouncements = useCallback(async () => {
        try {
            const response = await getAdminAnnouncements();
            setAnnouncements(response.announcements ?? []);
        } catch (error) {
            setAnnouncements([]);
            setAnnouncementsError(
                error.response?.data?.message ||
                'Unable to load announcements. Check whether the announcements database setup has been applied.'
            );
        } finally {
            setAnnouncementsLoading(false);
        }
    }, []);

    useEffect(() => {
        let cancelled = false;

        Promise.resolve().then(() => {
            if (cancelled) return;
            loadStatus();
            loadAnnouncements();
        });

        return () => {
            cancelled = true;
        };
    }, [loadStatus, loadAnnouncements, refreshKey]);

    const resetForm = () => {
        setForm(EMPTY_FORM);
        setEditingId(null);
        setFormError('');
    };

    const startEditing = (announcement) => {
        setEditingId(announcement.id);
        setForm({
            title: announcement.title,
            message: announcement.message,
            status: announcement.status
        });
        setFormError('');
    };

    const handleSubmit = async (event) => {
        event.preventDefault();
        setFormError('');

        const payload = {
            title: form.title.trim(),
            message: form.message.trim(),
            status: form.status
        };

        if (!payload.title || !payload.message) {
            setFormError('Enter both a title and a message.');
            return;
        }

        setSaving(true);

        try {
            if (editingId !== null) {
                await updateAdminAnnouncement(editingId, payload);
            } else {
                await createAdminAnnouncement(payload);
            }

            resetForm();
            await loadAnnouncements();
        } catch (error) {
            setFormError(
                error.response?.data?.message ||
                'Unable to save this announcement.'
            );
        } finally {
            setSaving(false);
        }
    };

    const changeAnnouncementStatus = async (announcement, status) => {
        setAnnouncementsError('');

        try {
            await updateAdminAnnouncement(announcement.id, {
                title: announcement.title,
                message: announcement.message,
                status
            });

            await loadAnnouncements();
        } catch (error) {
            setAnnouncementsError(
                error.response?.data?.message ||
                'Unable to update announcement status.'
            );
        }
    };

    const configuredCount = checks.filter((item) => item.available).length;

    return (
        <section className="admin-status-page">
            <header className="admin-page-header">
                <div>
                    <h1>Application Status</h1>
                    <p>
                        Check application configuration and manage maintenance announcements.
                    </p>
                </div>

                <button
                    type="button"
                    className="admin-refresh-button"
                    onClick={() => {
                        setStatusLoading(true);
                        setStatusError('');
                        setAnnouncementsLoading(true);
                        setAnnouncementsError('');
                        setRefreshKey((current) => current + 1);
                    }}
                    disabled={statusLoading || announcementsLoading}
                >
                    <RefreshCw size={16} />
                    Refresh
                </button>
            </header>

            <section className="admin-status-panel">
                <div className="admin-status-panel-heading">
                    <div>
                        <h2>
                            <Activity size={18} />
                            Application Configuration
                        </h2>
                        <p>
                            {statusLoading
                                ? 'Checking required database structures...'
                                : `${configuredCount} of ${checks.length} required structures are configured`}
                        </p>
                    </div>
                </div>

                {statusError && (
                    <div className="admin-error-message" role="alert">
                        {statusError}
                    </div>
                )}

                {statusLoading ? (
                    <p className="admin-status-message">Checking application configuration...</p>
                ) : checks.length === 0 ? (
                    <p className="admin-status-message">No configuration checks are available.</p>
                ) : (
                    <div className="admin-status-grid">
                        {checks.map((check) => (
                            <article className="admin-status-card" key={check.id}>
                                <div className="admin-status-card-heading">
                                    <h3>{check.name}</h3>
                                    {check.available ? (
                                        <CheckCircle2 className="admin-status-icon--available" size={19} />
                                    ) : (
                                        <AlertCircle className="admin-status-icon--missing" size={19} />
                                    )}
                                </div>

                                <p>{check.description}</p>

                                <span className={`admin-status-label ${check.available ? 'is-available' : 'is-missing'}`}>
                                    {STATUS_LABELS[check.status] || 'Check unavailable'}
                                </span>
                            </article>
                        ))}
                    </div>
                )}

                <p className="admin-status-note">
                    These checks confirm that required database structures exist.
                    They do not independently verify complete feature functionality.
                </p>
            </section>

            <section className="admin-status-panel">
                <div className="admin-status-panel-heading">
                    <div>
                        <h2>
                            <Megaphone size={18} />
                            Maintenance Announcements
                        </h2>
                        <p>
                            Create notices for users and control when they are visible.
                        </p>
                    </div>
                </div>

                {announcementsError && (
                    <div className="admin-error-message" role="alert">
                        {announcementsError}
                    </div>
                )}

                <form className="admin-announcement-form" onSubmit={handleSubmit}>
                    <div className="admin-announcement-form-heading">
                        <h3>
                            {editingId !== null ? 'Edit announcement' : 'Create announcement'}
                        </h3>

                        {editingId !== null && (
                            <button
                                type="button"
                                className="admin-announcement-cancel"
                                onClick={resetForm}
                            >
                                <X size={15} />
                                Cancel
                            </button>
                        )}
                    </div>

                    <label>
                        <span>Title</span>
                        <input
                            type="text"
                            maxLength={150}
                            value={form.title}
                            onChange={(event) => setForm((current) => ({
                                ...current,
                                title: event.target.value
                            }))}
                            placeholder="Announcement title"
                            required
                        />
                    </label>

                    <label>
                        <span>Message</span>
                        <textarea
                            maxLength={2000}
                            rows={4}
                            value={form.message}
                            onChange={(event) => setForm((current) => ({
                                ...current,
                                message: event.target.value
                            }))}
                            placeholder="Write the announcement users should see..."
                            required
                        />
                        <small>{form.message.length}/2000 characters</small>
                    </label>

                    <label>
                        <span>Visibility</span>
                        <select
                            value={form.status}
                            onChange={(event) => setForm((current) => ({
                                ...current,
                                status: event.target.value
                            }))}
                        >
                            <option value="draft">Draft</option>
                            <option value="published">Published</option>
                            <option value="inactive">Inactive</option>
                        </select>
                    </label>

                    {formError && (
                        <div className="admin-error-message" role="alert">
                            {formError}
                        </div>
                    )}

                    <button
                        type="submit"
                        className="admin-announcement-save"
                        disabled={saving || announcementsLoading}
                    >
                        <Save size={16} />
                        {saving ? 'Saving...' : editingId !== null ? 'Save changes' : 'Create announcement'}
                    </button>
                </form>

                <div className="admin-announcement-list-heading">
                    <h3>
                        <ClipboardList size={17} />
                        Existing announcements
                    </h3>
                    <span>{announcements.length} total</span>
                </div>

                {announcementsLoading ? (
                    <p className="admin-status-message">Loading announcements...</p>
                ) : announcements.length === 0 ? (
                    <p className="admin-status-message">
                        No announcements found.
                    </p>
                ) : (
                    <div className="admin-announcement-list">
                        {announcements.map((announcement) => (
                            <article className="admin-announcement-card" key={announcement.id}>
                                <div className="admin-announcement-card-heading">
                                    <div>
                                        <h4>{announcement.title}</h4>
                                        <span className={`admin-announcement-status status-${announcement.status}`}>
                                            {announcement.status}
                                        </span>
                                    </div>

                                    <span className="admin-announcement-date">
                                        Updated {formatTimestamp(announcement.updated_at)}
                                    </span>
                                </div>

                                <p className="admin-announcement-message">
                                    {announcement.message}
                                </p>

                                <div className="admin-announcement-actions">
                                    <button
                                        type="button"
                                        onClick={() => startEditing(announcement)}
                                    >
                                        <Pencil size={14} />
                                        Edit
                                    </button>

                                    {announcement.status !== 'published' && (
                                        <button
                                            type="button"
                                            onClick={() => changeAnnouncementStatus(announcement, 'published')}
                                        >
                                            <CheckCircle2 size={14} />
                                            Publish
                                        </button>
                                    )}

                                    {announcement.status !== 'inactive' && (
                                        <button
                                            type="button"
                                            onClick={() => changeAnnouncementStatus(announcement, 'inactive')}
                                        >
                                            <XCircle size={14} />
                                            Deactivate
                                        </button>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                )}
            </section>
        </section>
    );
}

export default ApplicationStatus;