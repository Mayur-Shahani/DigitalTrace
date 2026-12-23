import { useEffect, useState } from 'react';
import {
    CalendarDays,
    ChevronLeft,
    ChevronRight,
    ClipboardList,
    LogIn,
    RefreshCw,
    UserCheck,
    UserX
} from 'lucide-react';
import { getAdminActivity } from '../services/adminService';

const ACTIONS = [
    { value: '', label: 'All activity' },
    { value: 'ADMIN_LOGIN', label: 'Admin login' },
    { value: 'ACCOUNT_ACTIVATED', label: 'Account activated' },
    { value: 'ACCOUNT_DEACTIVATED', label: 'Account deactivated' },
    { value: 'SYSTEM_SETTINGS_UPDATED', label: 'System settings updated' }
];

const ACTION_DETAILS = {
    ADMIN_LOGIN: {
        label: 'Admin login',
        icon: LogIn,
        className: 'admin-activity-action--login'
    },
    ACCOUNT_ACTIVATED: {
        label: 'Account activated',
        icon: UserCheck,
        className: 'admin-activity-action--activated'
    },
    ACCOUNT_DEACTIVATED: {
        label: 'Account deactivated',
        icon: UserX,
        className: 'admin-activity-action--deactivated'
    },
    SYSTEM_SETTINGS_UPDATED: {
        label: 'System settings updated',
        icon: ClipboardList,
        className: ''
    }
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

function AdminActivityLogs() {
    const [action, setAction] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [page, setPage] = useState(1);
    const [refreshKey, setRefreshKey] = useState(0);
    const [activities, setActivities] = useState([]);
    const [pagination, setPagination] = useState({
        page: 1,
        limit: 25,
        total: 0,
        totalPages: 1
    });
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;

        const loadActivity = async () => {
            setLoading(true);
            setError('');

            try {
                const response = await getAdminActivity({
                    action,
                    startDate,
                    endDate,
                    page,
                    limit: 25
                });

                if (active) {
                    setActivities(response.activities ?? []);
                    setPagination(response.pagination ?? {
                        page: 1,
                        limit: 25,
                        total: 0,
                        totalPages: 1
                    });
                }
            } catch (err) {
                if (active) {
                    setActivities([]);
                    setPagination({
                        page: 1,
                        limit: 25,
                        total: 0,
                        totalPages: 1
                    });
                    setError(
                        err.response?.data?.message ||
                        'Unable to load Admin activity logs.'
                    );
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        loadActivity();

        return () => {
            active = false;
        };
    }, [action, startDate, endDate, page, refreshKey]);

    const updateFilter = (setter, value) => {
        setter(value);
        setPage(1);
    };

    return (
        <section className="admin-activity-page">
            <header className="admin-page-header">
                <div>
                    <p className="admin-eyebrow">ADMINISTRATION</p>
                    <h1>Admin Activity</h1>
                    <p>
                        Review administrative sign-ins and account status changes.
                    </p>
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

            <section className="admin-report-filters admin-activity-filters">
                <div className="admin-report-filter-heading">
                    <CalendarDays size={18} />
                    <div>
                        <h2>Filter Activity</h2>
                        <p>Choose an event type or date range</p>
                    </div>
                </div>

                <div className="admin-activity-filter-fields">
                    <label>
                        <span>Activity type</span>
                        <select
                            value={action}
                            onChange={(event) => updateFilter(setAction, event.target.value)}
                        >
                            {ACTIONS.map((item) => (
                                <option key={item.value} value={item.value}>
                                    {item.label}
                                </option>
                            ))}
                        </select>
                    </label>

                    <label>
                        <span>Start date</span>
                        <input
                            type="date"
                            value={startDate}
                            max={endDate || undefined}
                            onChange={(event) => updateFilter(setStartDate, event.target.value)}
                        />
                    </label>

                    <label>
                        <span>End date</span>
                        <input
                            type="date"
                            value={endDate}
                            min={startDate || undefined}
                            onChange={(event) => updateFilter(setEndDate, event.target.value)}
                        />
                    </label>
                </div>
            </section>

            {error && (
                <div className="admin-error-message" role="alert">
                    {error}
                </div>
            )}

            <section className="admin-activity-panel">
                <div className="admin-activity-panel-heading">
                    <div>
                        <h2>
                            <ClipboardList size={18} />
                            Activity Log
                        </h2>
                        <p>
                            {loading
                                ? 'Loading activity records...'
                                : `${pagination.total.toLocaleString()} recorded events`}
                        </p>
                    </div>
                    <span className="admin-activity-page-size">25 per page</span>
                </div>

                <div className="admin-accounts-table-wrapper">
                    <table className="admin-accounts-table admin-activity-table">
                        <thead>
                            <tr>
                                <th>Activity</th>
                                <th>Performed by</th>
                                <th>Affected account</th>
                                <th>Date &amp; time</th>
                            </tr>
                        </thead>
                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan="4" className="admin-accounts-message">
                                        Loading activity records...
                                    </td>
                                </tr>
                            ) : activities.length === 0 ? (
                                <tr>
                                    <td colSpan="4" className="admin-accounts-message">
                                        No activity records found for these filters.
                                    </td>
                                </tr>
                            ) : (
                                activities.map((item) => {
                                    const details = ACTION_DETAILS[item.action] ?? {
                                        label: item.action,
                                        icon: ClipboardList,
                                        className: ''
                                    };
                                    const Icon = details.icon;

                                    return (
                                        <tr key={item.id}>
                                            <td>
                                                <span className={`admin-activity-action ${details.className}`}>
                                                    <Icon size={15} />
                                                    {details.label}
                                                </span>
                                            </td>
                                            <td>
                                                <span className="admin-activity-person">
                                                    {item.actor_name || 'Unavailable'}
                                                </span>
                                            </td>
                                            <td>
                                                <span className="admin-activity-person">
                                                    {item.target_name || 'Not applicable'}
                                                </span>
                                            </td>
                                            <td>
                                                <span className="admin-activity-timestamp">
                                                    {formatTimestamp(item.created_at)}
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="admin-accounts-pagination">
                    <span>
                        {pagination.total === 0
                            ? 'No records'
                            : `Showing ${((pagination.page - 1) * pagination.limit) + 1}-${Math.min(pagination.page * pagination.limit, pagination.total)} of ${pagination.total}`}
                    </span>

                    <div>
                        <button
                            type="button"
                            onClick={() => setPage((current) => Math.max(1, current - 1))}
                            disabled={loading || page <= 1}
                        >
                            <ChevronLeft size={15} />
                            Previous
                        </button>

                        <span>
                            Page {pagination.page} of {pagination.totalPages}
                        </span>

                        <button
                            type="button"
                            onClick={() => setPage((current) => Math.min(pagination.totalPages, current + 1))}
                            disabled={loading || page >= pagination.totalPages}
                        >
                            Next
                            <ChevronRight size={15} />
                        </button>
                    </div>
                </div>
            </section>

            <p className="admin-activity-privacy-note">
                Activity records contain administrative actions only. Passwords,
                browsing history, website URLs and uploaded file contents are not logged here.
            </p>
        </section>
    );
}

export default AdminActivityLogs;