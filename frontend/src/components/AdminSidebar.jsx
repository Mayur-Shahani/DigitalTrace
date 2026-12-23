import {
    Activity,
    BarChart3,
    ClipboardList,
    LayoutDashboard,
    LifeBuoy,
    LogOut,
    Settings,
    Users
} from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { clearAuthSession } from '../services/api';

const adminMenu = [
    { label: 'Overview', path: '/admin', icon: LayoutDashboard, end: true },
    { label: 'Manage Accounts', path: '/admin/accounts', icon: Users },
    { label: 'Usage Reports', path: '/admin/reports', icon: BarChart3 },
    { label: 'Application Status', path: '/admin/status', icon: Activity },
    { label: 'Admin Activity', path: '/admin/activity', icon: ClipboardList },
    { label: 'System Settings', path: '/admin/settings', icon: Settings },
    { label: 'Help & Support', path: '/admin/support', icon: LifeBuoy }
];

function AdminSidebar() {
    const navigate = useNavigate();

    const handleLogout = () => {
        clearAuthSession();
        navigate('/login', { replace: true });
    };

    return (
        <aside className="admin-sidebar">
            <div className="admin-sidebar-brand">
                <div className="admin-brand-mark">DT</div>
                <div>
                    <h2>DigitalTrace</h2>
                    <span>Administration</span>
                </div>
            </div>

            <div className="admin-sidebar-section-label">
                ADMINISTRATION
            </div>

            <nav className="admin-sidebar-nav">
                {adminMenu.map(({ label, path, icon: Icon, end }) => (
                    <NavLink
                        key={path}
                        to={path}
                        end={end}
                        className={({ isActive }) =>
                            `admin-nav-link${isActive ? ' active' : ''}`
                        }
                    >
                        <Icon size={19} />
                        <span>{label}</span>
                    </NavLink>
                ))}
            </nav>

            <div className="admin-sidebar-footer">
                <button
                    type="button"
                    className="admin-logout-button"
                    onClick={handleLogout}
                >
                    <LogOut size={19} />
                    <span>Logout</span>
                </button>
            </div>
        </aside>
    );
}

export default AdminSidebar;
