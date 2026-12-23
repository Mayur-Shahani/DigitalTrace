import { useEffect, useMemo, useState } from 'react';
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    Tooltip,
    Legend,
    Filler
} from 'chart.js';
import { Line, Bar } from 'react-chartjs-2';
import {
    Users,
    FileUp,
    Database,
    Activity,
    RefreshCw,
    CalendarDays
} from 'lucide-react';
import { getAdminUsageReports } from '../services/adminService';

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    Tooltip,
    Legend,
    Filler
);

const formatDate = (date) => {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};

const today = new Date();
const defaultEndDate = formatDate(today);
const defaultStart = new Date(today);
defaultStart.setDate(defaultStart.getDate() - 29);

const defaultStartDate = formatDate(defaultStart);

const numberFormat = new Intl.NumberFormat();
const EMPTY_DAILY = [];

const reportCards = [
    {
        key: 'registrations',
        label: 'New Registrations',
        description: 'Accounts created in this period',
        icon: Users
    },
    {
        key: 'uploads',
        label: 'Total Uploads',
        description: 'History files uploaded',
        icon: FileUp
    },
    {
        key: 'processed_records',
        label: 'Processed Records',
        description: 'Imported CSV rows',
        icon: Database
    },
    {
        key: 'active_days',
        label: 'Reporting Days',
        description: 'Days included in this report',
        icon: CalendarDays
    }
];

const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
        intersect: false,
        mode: 'index'
    },
    plugins: {
        legend: {
            position: 'top',
            labels: {
                color: '#CBD5E1',
                usePointStyle: true,
                padding: 18,
                font: { size: 11 }
            }
        },
        tooltip: {
            backgroundColor: '#17243A',
            titleColor: '#F1F5F9',
            bodyColor: '#CBD5E1',
            borderColor: '#334155',
            borderWidth: 1,
            padding: 12
        }
    },
    scales: {
        x: {
            ticks: {
                color: '#94A3B8',
                maxTicksLimit: 12,
                maxRotation: 0
            },
            grid: { display: false },
            border: { display: false }
        },
        y: {
            beginAtZero: true,
            ticks: {
                color: '#94A3B8',
                precision: 0
            },
            grid: {
                color: 'rgba(148, 163, 184, 0.12)'
            },
            border: { display: false }
        }
    }
};

function UsageReports() {
    const [startDate, setStartDate] = useState(defaultStartDate);
    const [endDate, setEndDate] = useState(defaultEndDate);
    const [report, setReport] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [refreshKey, setRefreshKey] = useState(0);

    useEffect(() => {
        let active = true;

        const loadReports = async () => {
            setLoading(true);
            setError('');

            try {
                const response = await getAdminUsageReports({
                    startDate,
                    endDate
                });

                if (active) {
                    setReport(response);
                }
            } catch (err) {
                if (active) {
                    setError(
                        err.response?.data?.message ||
                        'Unable to load usage reports.'
                    );
                    setReport(null);
                }
            } finally {
                if (active) {
                    setLoading(false);
                }
            }
        };

        loadReports();

        return () => {
            active = false;
        };
    }, [startDate, endDate, refreshKey]);

    const daily = report?.daily ?? EMPTY_DAILY;

    const totals = useMemo(() => {
        return daily.reduce((result, item) => ({
            registrations: result.registrations + Number(item.registrations || 0),
            uploads: result.uploads + Number(item.uploads || 0),
            processed_records: result.processed_records + Number(item.processed_records || 0)
        }), {
            registrations: 0,
            uploads: 0,
            processed_records: 0
        });
    }, [daily]);

    const labels = daily.map((item) => {
        const date = new Date(`${item.date}T00:00:00`);
        return date.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric'
        });
    });

    const activityData = {
        labels,
        datasets: [
            {
                label: 'Registrations',
                data: daily.map((item) => Number(item.registrations || 0)),
                borderColor: '#60A5FA',
                backgroundColor: 'rgba(96, 165, 250, 0.12)',
                pointBackgroundColor: '#60A5FA',
                fill: true,
                tension: 0.35
            },
            {
                label: 'Uploads',
                data: daily.map((item) => Number(item.uploads || 0)),
                borderColor: '#A78BFA',
                backgroundColor: 'rgba(167, 139, 250, 0.10)',
                pointBackgroundColor: '#A78BFA',
                fill: true,
                tension: 0.35
            }
        ]
    };

    const recordsData = {
        labels,
        datasets: [
            {
                label: 'Processed Records',
                data: daily.map((item) => Number(item.processed_records || 0)),
                backgroundColor: 'rgba(56, 189, 248, 0.62)',
                borderColor: '#38BDF8',
                borderWidth: 1,
                borderRadius: 5,
                maxBarThickness: 28
            }
        ]
    };

    return (
        <section className="admin-reports-page">
            <header className="admin-page-header">
                <div>
                    <p className="admin-eyebrow">ADMINISTRATION</p>
                    <h1>Usage Reports</h1>
                    <p>
                        Review registration, upload and processing activity
                        across DigitalTrace.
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

            <section className="admin-report-filters">
                <div className="admin-report-filter-heading">
                    <CalendarDays size={18} />
                    <div>
                        <h2>Date Range</h2>
                        <p>Select the reporting period</p>
                    </div>
                </div>

                <div className="admin-report-date-fields">
                    <label>
                        <span>Start date</span>
                        <input
                            type="date"
                            value={startDate}
                            max={endDate}
                            onChange={(event) => setStartDate(event.target.value)}
                        />
                    </label>

                    <label>
                        <span>End date</span>
                        <input
                            type="date"
                            value={endDate}
                            min={startDate}
                            max={defaultEndDate}
                            onChange={(event) => setEndDate(event.target.value)}
                        />
                    </label>
                </div>
            </section>

            {error && (
                <div className="admin-error-message" role="alert">
                    {error}
                </div>
            )}

            <div className="admin-overview-grid">
                {reportCards.map(({ key, label, description, icon: Icon }) => {
                    const value = key === 'active_days'
                        ? daily.length
                        : totals[key];

                    return (
                        <article className="admin-stat-card" key={key}>
                            <div className="admin-stat-card-top">
                                <span>{label}</span>
                                <Icon size={21} />
                            </div>

                            <strong>
                                {loading ? '...' : numberFormat.format(value ?? 0)}
                            </strong>

                            <p>{description}</p>
                        </article>
                    );
                })}
            </div>

            <div className="admin-report-chart-grid">
                <section className="admin-report-chart-card">
                    <div className="admin-report-chart-heading">
                        <div>
                            <h2>Registration & Upload Trends</h2>
                            <p>Daily new accounts and uploaded files</p>
                        </div>
                        <Activity size={19} />
                    </div>

                    <div className="admin-report-chart">
                        {loading ? (
                            <p className="admin-report-chart-message">Loading report data...</p>
                        ) : daily.length ? (
                            <Line data={activityData} options={chartOptions} />
                        ) : (
                            <p className="admin-report-chart-message">No activity found for this period.</p>
                        )}
                    </div>
                </section>

                <section className="admin-report-chart-card">
                    <div className="admin-report-chart-heading">
                        <div>
                            <h2>Processed Records</h2>
                            <p>Daily imported CSV rows</p>
                        </div>
                        <Database size={19} />
                    </div>

                    <div className="admin-report-chart">
                        {loading ? (
                            <p className="admin-report-chart-message">Loading report data...</p>
                        ) : daily.length ? (
                            <Bar data={recordsData} options={chartOptions} />
                        ) : (
                            <p className="admin-report-chart-message">No records found for this period.</p>
                        )}
                    </div>
                </section>
            </div>

            <p className="admin-report-privacy-note">
                Reports contain aggregate usage totals only. Individual browsing
                history, website URLs and uploaded file contents are not displayed.
            </p>
        </section>
    );
}

export default UsageReports;