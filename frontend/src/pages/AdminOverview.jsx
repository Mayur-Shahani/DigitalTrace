import { useEffect, useState } from 'react';
import {
    Activity,
    Database,
    FileUp,
    Users,
    RefreshCw
} from 'lucide-react';
import { getAdminOverview } from '../services/adminService';

const overviewCards = [
    {
        key: 'total_accounts',
        label: 'Registered Accounts',
        icon: Users,
        description: 'Total registered accounts'
    },
    {
        key: 'active_accounts',
        label: 'Active Accounts',
        icon: Activity,
        description: 'Accounts currently active'
    },
    {
        key: 'total_uploads',
        label: 'Total Uploads',
        icon: FileUp,
        description: 'Uploaded history files'
    },
    {
        key: 'processed_records',
        label: 'Processed Records',
        icon: Database,
        description: 'Records processed by the system'
    }
];

function AdminOverview() {
    const [overview, setOverview] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        let active = true;

        const loadOverview = async () => {
            try {
                const response = await getAdminOverview();

                if (active) {
                    setOverview(response.overview);
                    setError('');
                }
            } catch (err) {
                if (active) {
                    setError(
                        err.response?.data?.message ||
                        'Unable to load the administration overview.'
                    );
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        loadOverview();

        return () => {
            active = false;
        };
    }, [refreshKey]);

    return (
        <section className="admin-overview-page">
            <header className="admin-page-header">
                <div>
                    <p className="admin-eyebrow">ADMINISTRATION</p>
                    <h1>Dashboard Overview</h1>
                    <p>
                        Monitor DigitalTrace usage and account activity.
                    </p>
                </div>
                <button
                    type="button"
                    className="admin-refresh-button"
                    onClick={() => { setLoading(true); setRefreshKey((current) => current + 1); }}
                    disabled={loading}
                >
                    <RefreshCw size={16} />
                    {loading ? 'Refreshing...' : 'Refresh'}
                </button>
            </header>

            {error && (
                <div className="admin-error-message" role="alert">
                    {error}
                </div>
            )}

            <div className="admin-overview-grid">
                {overviewCards.map(({ key, label, icon: Icon, description }) => (
                    <article className="admin-stat-card" key={key}>
                        <div className="admin-stat-card-top">
                            <span>{label}</span>
                            <Icon size={21} />
                        </div>

                        <strong>
                            {loading
                                ? '...'
                                : Number(overview?.[key] ?? 0).toLocaleString()}
                        </strong>

                        <p>{description}</p>
                    </article>
                ))}
            </div>

            {!loading && overview && (
                <section className="admin-account-summary">
                    <h2>Account Summary</h2>
                    <div>
                        <span>Inactive Accounts</span>
                        <strong>
                            {Number(
                                overview.inactive_accounts ?? 0
                            ).toLocaleString()}
                        </strong>
                    </div>
                </section>
            )}
        </section>
    );
}

export default AdminOverview;
