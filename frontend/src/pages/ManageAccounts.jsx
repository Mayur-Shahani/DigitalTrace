import { useEffect, useState } from 'react';
import {
    ChevronLeft,
    ChevronRight,
    Search,
    Users,
    X
} from 'lucide-react';
import { getAdminAccounts, updateAdminAccountStatus } from '../services/adminService';

function formatDate(value) {
    if (!value) return 'N/A';

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return 'N/A';

    return date.toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

function ManageAccounts() {
    const [accounts, setAccounts] = useState([]);
    const [pagination, setPagination] = useState({
        page: 1,
        limit: 25,
        total: 0,
        totalPages: 1
    });
    const [searchInput, setSearchInput] = useState('');
    const [search, setSearch] = useState('');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [selectedAccount, setSelectedAccount] = useState(null);
    const [statusUpdating, setStatusUpdating] = useState(false);
    const [statusError, setStatusError] = useState('');
    useEffect(() => {
        if (!selectedAccount) return;

        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setSelectedAccount(null);
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [selectedAccount]);

    useEffect(() => {
        const timer = setTimeout(() => {
            setSearch(searchInput.trim());
        }, 350);

        return () => clearTimeout(timer);
    }, [searchInput]);

    useEffect(() => {
        let active = true;

        const loadAccounts = async () => {
            setLoading(true);
            setError('');

            try {
                const response = await getAdminAccounts({
                    page: pagination.page,
                    limit: pagination.limit,
                    search
                });

                if (!active) return;

                setAccounts(response.accounts || []);
                setPagination(response.pagination || {
                    page: 1,
                    limit: 25,
                    total: 0,
                    totalPages: 1
                });
            } catch (err) {
                if (!active) return;

                setError(
                    err.response?.data?.message ||
                    'Unable to load accounts. Please try again.'
                );
                setAccounts([]);
            } finally {
                if (active) setLoading(false);
            }
        };

        loadAccounts();

        return () => {
            active = false;
        };
    }, [pagination.page, pagination.limit, search]);

    const handleAccountStatusToggle = async () => {
        if (!selectedAccount || statusUpdating) return;

        const nextStatus = !selectedAccount.is_active;
        const action = nextStatus ? 'activate' : 'deactivate';

        const confirmed = window.confirm(
            `Are you sure you want to ${action} ${selectedAccount.name}'s account?`
        );

        if (!confirmed) return;

        setStatusUpdating(true);
        setStatusError('');

        try {
            const response = await updateAdminAccountStatus(
                selectedAccount.id,
                nextStatus
            );

            const updatedAccount = response.account;

            setAccounts((current) =>
                current.map((account) =>
                    account.id === updatedAccount.id
                        ? updatedAccount
                        : account
                )
            );

            setSelectedAccount(updatedAccount);
        } catch (err) {
            setStatusError(
                err.response?.data?.message ||
                'Unable to update account status. Please try again.'
            );
        } finally {
            setStatusUpdating(false);
        }
    };

    const handleSearchChange = (value) => {
        setSearchInput(value);
        setPagination((current) => ({
            ...current,
            page: 1
        }));
    };

    const changePage = (nextPage) => {
        setPagination((current) => ({
            ...current,
            page: nextPage
        }));
    };

    const totalPages = Math.max(1, pagination.totalPages || 1);
    const firstRecord = pagination.total === 0
        ? 0
        : (pagination.page - 1) * pagination.limit + 1;
    const lastRecord = Math.min(
        pagination.page * pagination.limit,
        pagination.total
    );

    return (
        <section className="admin-accounts-page">
            <header className="admin-page-header">
                <div>
                    <p className="admin-eyebrow">ADMINISTRATION</p>
                    <h1>Manage Accounts</h1>
                    <p>
                        View and search registered DigitalTrace accounts.
                    </p>
                </div>
            </header>

            <section className="admin-account-summary">
                <div className="admin-accounts-summary-heading">
                    <div>
                        <h2>Registered Accounts</h2>
                        <p>
                            Account information and current access status.
                        </p>
                    </div>
                    <Users size={22} />
                </div>

                <div className="admin-accounts-toolbar">
                    <label className="admin-account-search">
                        <Search size={18} />
                        <input
                            type="search"
                            value={searchInput}
                            onChange={(event) =>
                                handleSearchChange(event.target.value)
                            }
                            placeholder="Search by name or email..."
                            aria-label="Search accounts by name or email"
                        />
                    </label>

                    <span className="admin-accounts-total">
                        {pagination.total.toLocaleString()} accounts
                    </span>
                </div>

                {error && (
                    <div className="admin-error-message" role="alert">
                        {error}
                    </div>
                )}

                <div className="admin-accounts-table-wrapper">
                    <table className="admin-accounts-table">
                        <thead>
                            <tr>
                                <th>Account</th>
                                <th>Role</th>
                                <th>Status</th>
                                <th>Registered</th>
                            </tr>
                        </thead>

                        <tbody>
                            {loading ? (
                                <tr>
                                    <td colSpan="4" className="admin-accounts-message">
                                        Loading accounts...
                                    </td>
                                </tr>
                            ) : error ? (
                                <tr>
                                    <td colSpan="4" className="admin-accounts-message">
                                        Accounts could not be loaded.
                                    </td>
                                </tr>
                            ) : accounts.length === 0 ? (
                                <tr>
                                    <td colSpan="4" className="admin-accounts-message">
                                        No accounts found.
                                    </td>
                                </tr>
                            ) : (
                                accounts.map((account) => (
                                    <tr key={account.id}>
                                        <td>
                                            <button type="button" className="admin-account-identity admin-account-identity-button" onClick={() => setSelectedAccount(account)} aria-label={`View details for ${account.name}`}>
                                                <strong>{account.name}</strong>
                                                <span>{account.email}</span>
                                            </button>
                                        </td>
                                        <td>
                                            <span className={`admin-role-label ${
                                                account.role === 'ADMIN'
                                                    ? 'admin-role-label--admin'
                                                    : ''
                                            }`}>
                                                {account.role}
                                            </span>
                                        </td>
                                        <td>
                                            <span className={`admin-status-label ${
                                                account.is_active
                                                    ? 'admin-status-label--active'
                                                    : 'admin-status-label--inactive'
                                            }`}>
                                                {account.is_active ? 'Active' : 'Inactive'}
                                            </span>
                                        </td>
                                        <td>{formatDate(account.created_at)}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                <footer className="admin-accounts-pagination">
                    <span>
                        Showing {firstRecord}-{lastRecord} of{' '}
                        {pagination.total.toLocaleString()} accounts
                    </span>

                    <div>
                        <button
                            type="button"
                            onClick={() => changePage(pagination.page - 1)}
                            disabled={loading || pagination.page <= 1}
                            aria-label="Previous page"
                        >
                            <ChevronLeft size={17} />
                            Previous
                        </button>

                        <span>
                            Page {pagination.page} of {totalPages}
                        </span>

                        <button
                            type="button"
                            onClick={() => changePage(pagination.page + 1)}
                            disabled={loading || pagination.page >= totalPages}
                            aria-label="Next page"
                        >
                            Next
                            <ChevronRight size={17} />
                        </button>
                    </div>
                </footer>
            </section>
            {selectedAccount && (
                <div
                    className="admin-account-modal-backdrop"
                    onMouseDown={(event) => {
                        if (event.target === event.currentTarget) {
                            setSelectedAccount(null);
                        }
                    }}
                >
                    <section
                        className="admin-account-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="admin-account-modal-title"
                    >
                        <header>
                            <div>
                                <p className="admin-eyebrow">ACCOUNT DETAILS</p>
                                <h2 id="admin-account-modal-title">
                                    {selectedAccount.name}
                                </h2>
                            </div>

                            <button
                                type="button"
                                className="admin-account-modal-close"
                                onClick={() => setSelectedAccount(null)}
                                aria-label="Close account details"
                            >
                                <X size={19} />
                            </button>
                        </header>

                        <div className="admin-account-details">
                            <div>
                                <span>Account ID</span>
                                <strong>{selectedAccount.id}</strong>
                            </div>
                            <div>
                                <span>Full Name</span>
                                <strong>{selectedAccount.name}</strong>
                            </div>
                            <div>
                                <span>Email Address</span>
                                <strong>{selectedAccount.email}</strong>
                            </div>
                            <div>
                                <span>Role</span>
                                <strong>{selectedAccount.role}</strong>
                            </div>
                            <div>
                                <span>Account Status</span>
                                <strong>
                                    {selectedAccount.is_active ? 'Active' : 'Inactive'}
                                </strong>
                            </div>
                            <div>
                                <span>Registration Date</span>
                                <strong>{formatDate(selectedAccount.created_at)}</strong>
                            </div>
                        </div>

                        {statusError && (
                            <p role="alert">{statusError}</p>
                        )}

                        <footer>
                            <button
                                type="button"
                                onClick={handleAccountStatusToggle}
                                disabled={statusUpdating}
                            >
                                {statusUpdating
                                    ? 'Updating...'
                                    : selectedAccount.is_active
                                        ? 'Deactivate Account'
                                        : 'Activate Account'}
                            </button>
                            <button
                                type="button"
                                onClick={() => setSelectedAccount(null)}
                                disabled={statusUpdating}
                            >
                                Close
                            </button>
                        </footer>
                    </section>
                </div>
            )}
        </section>
    );
}

export default ManageAccounts;