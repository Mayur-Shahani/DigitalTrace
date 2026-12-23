import { useEffect, useMemo, useState } from 'react';
import {
    LifeBuoy,
    MessageSquare,
    RefreshCw,
    Search,
    Send,
    Clock3,
    CheckCircle2
} from 'lucide-react';
import {
    getAdminFeedback,
    updateAdminFeedback
} from '../services/adminService';

const STATUS_LABELS = {
    pending: 'Pending',
    in_progress: 'In Progress',
    resolved: 'Resolved'
};

const formatTimestamp = (value) => {
    if (!value) return 'Unknown';

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';

    return new Intl.DateTimeFormat(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short'
    }).format(date);
};

function AdminSupport() {
    const [submissions, setSubmissions] = useState([]);
    const [statusFilter, setStatusFilter] = useState('');
    const [search, setSearch] = useState('');
    const [selectedId, setSelectedId] = useState(null);
    const [response, setResponse] = useState('');
    const [newStatus, setNewStatus] = useState('pending');
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [refreshKey, setRefreshKey] = useState(0);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    useEffect(() => {
        let active = true;

        const loadFeedback = async () => {
            setLoading(true);
            setError('');

            try {
                const result = await getAdminFeedback();
                if (active) {
                    setSubmissions(result.submissions ?? []);
                }
            } catch (err) {
                if (active) {
                    setSubmissions([]);
                    setError(
                        err.response?.data?.message ||
                        'Unable to load feedback and support submissions.'
                    );
                }
            } finally {
                if (active) setLoading(false);
            }
        };

        loadFeedback();

        return () => {
            active = false;
        };
    }, [refreshKey]);

    const filteredSubmissions = useMemo(() => {
        const term = search.trim().toLowerCase();

        return submissions.filter((item) => {
            const matchesStatus = !statusFilter || item.status === statusFilter;
            const matchesSearch = !term || [
                item.subject,
                item.message,
                item.user_name,
                item.user_email,
                item.category
            ].some((value) => String(value || '').toLowerCase().includes(term));

            return matchesStatus && matchesSearch;
        });
    }, [submissions, statusFilter, search]);

    const selected = submissions.find((item) => item.id === selectedId) || null;

    const openSubmission = (item) => {
        setSelectedId(item.id);
        setResponse(item.admin_response || '');
        setNewStatus(item.status);
        setSuccess('');
        setError('');
    };

    const saveUpdate = async () => {
        if (!selected) return;

        setSaving(true);
        setError('');
        setSuccess('');

        try {
            const result = await updateAdminFeedback(selected.id, {
                status: newStatus,
                admin_response: response.trim() || null
            });

            setSubmissions((current) =>
                current.map((item) =>
                    item.id === selected.id
                        ? { ...item, ...result.submission }
                        : item
                )
            );

            setSuccess('Submission updated successfully.');
        } catch (err) {
            setError(
                err.response?.data?.message ||
                'Unable to update this submission.'
            );
        } finally {
            setSaving(false);
        }
    };

    const counts = {
        pending: submissions.filter((item) => item.status === 'pending').length,
        inProgress: submissions.filter((item) => item.status === 'in_progress').length,
        resolved: submissions.filter((item) => item.status === 'resolved').length
    };

    return (
        <section className="admin-support-page">
            <header className="admin-page-header">
                <div>
                    <p className="admin-eyebrow">ADMINISTRATION</p>
                    <h1>Help &amp; Support</h1>
                    <p>Review user feedback and support requests, and manage responses.</p>
                </div>

                <button
                    type="button"
                    className="admin-refresh-button"
                    onClick={() => setRefreshKey((current) => current + 1)}
                    disabled={loading}
                >
                    <RefreshCw size={16} />
                    {loading ? 'Refreshing...' : 'Refresh'}
                </button>
            </header>

            <div className="admin-support-stats">
                <article>
                    <MessageSquare size={19} />
                    <span>Total submissions</span>
                    <strong>{submissions.length}</strong>
                </article>
                <article>
                    <Clock3 size={19} />
                    <span>Pending</span>
                    <strong>{counts.pending}</strong>
                </article>
                <article>
                    <LifeBuoy size={19} />
                    <span>In progress</span>
                    <strong>{counts.inProgress}</strong>
                </article>
                <article>
                    <CheckCircle2 size={19} />
                    <span>Resolved</span>
                    <strong>{counts.resolved}</strong>
                </article>
            </div>

            {error && <div className="admin-error-message" role="alert">{error}</div>}
            {success && <div className="admin-support-success" role="status">{success}</div>}

            <section className="admin-support-panel">
                <div className="admin-support-toolbar">
                    <label className="admin-support-search">
                        <Search size={17} />
                        <input
                            type="search"
                            value={search}
                            onChange={(event) => setSearch(event.target.value)}
                            placeholder="Search subject, user or message"
                        />
                    </label>

                    <label className="admin-support-status-filter">
                        <span>Status</span>
                        <select
                            value={statusFilter}
                            onChange={(event) => setStatusFilter(event.target.value)}
                        >
                            <option value="">All statuses</option>
                            <option value="pending">Pending</option>
                            <option value="in_progress">In Progress</option>
                            <option value="resolved">Resolved</option>
                        </select>
                    </label>
                </div>

                <div className="admin-accounts-table-wrapper">
                    <table className="admin-accounts-table">
                        <thead>
                            <tr>
                                <th>Submission</th>
                                <th>Category</th>
                                <th>Submitted by</th>
                                <th>Date</th>
                                <th>Status</th>
                                <th>Action</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan="6" className="admin-accounts-message">
                                        Loading submissions...
                                    </td>
                                </tr>
                            ) : filteredSubmissions.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="admin-accounts-message">
                                        No feedback or support submissions found.
                                    </td>
                                </tr>
                            ) : filteredSubmissions.map((item) => (
                                <tr key={item.id}>
                                    <td>
                                        <strong>{item.subject}</strong>
                                    </td>
                                    <td>{item.category === 'support' ? 'Support' : 'Feedback'}</td>
                                    <td>
                                        <span className="admin-support-user">{item.user_name}</span>
                                        <small className="admin-support-email">{item.user_email}</small>
                                    </td>
                                    <td>{formatTimestamp(item.created_at)}</td>
                                    <td>
                                        <span className={`admin-support-status status-${item.status}`}>
                                            {STATUS_LABELS[item.status] || item.status}
                                        </span>
                                    </td>
                                    <td>
                                        <button
                                            type="button"
                                            className="admin-support-view-button"
                                            onClick={() => openSubmission(item)}
                                        >
                                            View
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>

            {selected && (
                <section className="admin-support-detail">
                    <div className="admin-support-detail-heading">
                        <div>
                            <p className="admin-eyebrow">SUBMISSION #{selected.id}</p>
                            <h2>{selected.subject}</h2>
                            <p>{selected.user_name} · {selected.user_email}</p>
                        </div>
                        <button
                            type="button"
                            className="admin-support-view-button"
                            onClick={() => setSelectedId(null)}
                        >
                            Close
                        </button>
                    </div>

                    <div className="admin-support-message">
                        <span>{selected.category === 'support' ? 'Support request' : 'Feedback'}</span>
                        <p>{selected.message}</p>
                        <small>Submitted {formatTimestamp(selected.created_at)}</small>
                    </div>

                    <label className="admin-support-response">
                        <span>Admin response</span>
                        <textarea
                            value={response}
                            onChange={(event) => setResponse(event.target.value)}
                            maxLength={2000}
                            rows={5}
                            placeholder="Write a response for this submission..."
                        />
                    </label>

                    <div className="admin-support-update-row">
                        <label>
                            <span>Update status</span>
                            <select
                                value={newStatus}
                                onChange={(event) => setNewStatus(event.target.value)}
                            >
                                <option value="pending">Pending</option>
                                <option value="in_progress">In Progress</option>
                                <option value="resolved">Resolved</option>
                            </select>
                        </label>

                        <button
                            type="button"
                            className="admin-announcement-save"
                            onClick={saveUpdate}
                            disabled={saving}
                        >
                            <Send size={15} />
                            {saving ? 'Saving...' : 'Save response'}
                        </button>
                    </div>
                </section>
            )}
        </section>
    );
}

export default AdminSupport;
