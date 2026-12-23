
import {
    LayoutDashboard,
    History,
    ChartNoAxesCombined,
    Upload,
    Compass,
    Settings,
    LogOut,
    ShieldCheck
} from 'lucide-react';

import { useEffect, useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { getUserProfile, getAppConfig } from '../services/authService';
import { clearAuthSession, announceAuthChange } from '../services/api';

const menuItems = [
    {
        name: 'Dashboard',
        path: '/',
        icon: LayoutDashboard
    },
    {
        name: 'Browsing History',
        path: '/history',
        icon: History
    },
    {
        name: 'Analytics',
        path: '/analytics',
        icon: ChartNoAxesCombined
    },
    {
        name: 'Upload Data',
        path: '/upload',
        icon: Upload
    },
    {
        name: 'Import Guide',
        path: '/import-history',
        icon: Compass
    },
    {
        name: 'Settings',
        path: '/settings',
        icon: Settings
    }
];

function Sidebar() {
    const navigate = useNavigate();
    const [accountName, setAccountName] = useState('User');
    const [accountRole, setAccountRole] = useState('USER');
    const [appName, setAppName] = useState('DigitalTrace');
    const [appDescription, setAppDescription] = useState('Personal Dashboard');

    useEffect(() => {
        let active = true;

        getUserProfile()
            .then((profile) => {
                if (active) {
                    if (profile?.name) {
                        setAccountName(profile.name);
                    }
                    if (profile?.role) {
                        setAccountRole(profile.role.toUpperCase());
                    }
                }
            })
            .catch(() => {});

        return () => {
            active = false;
        };
    }, []);

        useEffect(() => {
        let active = true;

        getAppConfig()
            .then((config) => {
                if (active) {
                    if (config?.appName) setAppName(config.appName);
                    if (config?.appDescription) setAppDescription(config.appDescription);
                }
            })
            .catch(() => {});

        return () => {
            active = false;
        };
    }, []);
const accountInitial = accountName.trim().charAt(0).toUpperCase() || 'U';

    const handleLogout = () => {
        clearAuthSession();
        announceAuthChange();
        navigate('/login', { replace: true });
    };
    return (
        <aside className="sidebar">
            <div className="sidebar-brand">
                <div className="brand-icon">
                    <ShieldCheck size={25} />
                </div>

                <div>
                    <h2>{appName}</h2>
                    <span>{appDescription}</span>
                </div>
            </div>

            <div className="sidebar-section">
                <p className="sidebar-heading">MENU</p>

                <nav className="sidebar-nav">
                    {menuItems.map((item) => {
                        const Icon = item.icon;

                        return (
                            <NavLink
                                key={item.path}
                                to={item.path}
                                end={item.path === '/'}
                                className={({ isActive }) =>
                                    isActive
                                        ? 'nav-link active'
                                        : 'nav-link'
                                }
                            >
                                <Icon size={19} />
                                <span>{item.name}</span>
                            </NavLink>
                        );
                    })}
                </nav>
            </div>

            <div className="sidebar-account-card">
                <div className="account-profile">
                    <div className="account-avatar">{accountInitial}</div>
                    <div className="account-details">
                        <strong>{accountName}</strong>
                        <span>{accountRole}</span>
                    </div>
                </div>

                <div className="account-privacy">
                    <ShieldCheck size={16} />
                    <span>Your data is private</span>
                </div>
            </div>
            <button
                type="button"
                className="sidebar-logout"
                onClick={handleLogout}
            >
                <LogOut size={18} />
                <span>Logout</span>
            </button>
        </aside>
    );
}

export default Sidebar;
