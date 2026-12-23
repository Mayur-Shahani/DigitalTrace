import { useEffect, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';

function Layout({ theme, setTheme }) {
    const userId = sessionStorage.getItem('userId') || 'guest';
    const preferencesKey = `digitaltrace:dashboard-preferences:${userId}`;

    const [defaultPeriod, setDefaultPeriod] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
            return ['daily', 'weekly', 'monthly'].includes(saved.defaultPeriod)
                ? saved.defaultPeriod
                : 'daily';
        } catch {
            return 'daily';
        }
    });

    const [showRecentActivity, setShowRecentActivity] = useState(() => {
        try {
            const saved = JSON.parse(localStorage.getItem(preferencesKey) || '{}');
            return saved.showRecentActivity !== false;
        } catch {
            return true;
        }
    });

    useEffect(() => {
        localStorage.setItem(preferencesKey, JSON.stringify({
            defaultPeriod,
            showRecentActivity
        }));
    }, [preferencesKey, defaultPeriod, showRecentActivity]);

    return (
        <div className="app-layout">
            <Sidebar />

            <main className="main-content">
                <Outlet context={{
                    theme,
                    setTheme,
                    defaultPeriod,
                    setDefaultPeriod,
                    showRecentActivity,
                    setShowRecentActivity
                }} />
            </main>
        </div>
    );
}

export default Layout;
