
import { useEffect, useState } from 'react';

import './App.css';
import './redesign.css';
import './admin.css';

import { BrowserRouter, Routes, Route } from 'react-router-dom';

import Layout from './components/Layout';
import ProtectedRoute from './components/ProtectedRoute';
import RoleProtectedRoute from './components/RoleProtectedRoute';
import AdminLayout from './components/AdminLayout';
import AdminOverview from './pages/AdminOverview';
import ManageAccounts from './pages/ManageAccounts';
import UsageReports from './pages/UsageReports';
import AdminActivityLogs from './pages/AdminActivityLogs';
import ApplicationStatus from './pages/ApplicationStatus';
import AdminSupport from './pages/AdminSupport';
import AdminSystemSettings from './pages/AdminSystemSettings';

import Login from './pages/Login';
import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import Analytics from './pages/Analytics';
import HistoryPage from './pages/History';
import Upload from './pages/Upload';
import ImportHistory from './pages/ImportHistory';
import Settings from './pages/Settings';

function App() {
    const [theme, setTheme] = useState(() => {
        const savedTheme = localStorage.getItem('theme');

        return savedTheme === 'light' ? 'light' : 'dark';
    });

    useEffect(() => {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('theme', theme);
    }, [theme]);

    return (
        <BrowserRouter>
            <Routes>
                {/* Public routes */}
                <Route path="/login" element={<Login />} />
                <Route path="/register" element={<Register />} />

                {/* Protected routes */}
                <Route element={<ProtectedRoute />}>
                    {/* Existing user interface */}
                    <Route element={<RoleProtectedRoute allowedRole="USER" />}>
                        <Route
                            element={
                                <Layout
                                    theme={theme}
                                    setTheme={setTheme}
                                />
                            }
                        >
                            <Route path="/" element={<Dashboard />} />
                            <Route path="/analytics" element={<Analytics />} />
                            <Route path="/history" element={<HistoryPage />} />
                            <Route path="/upload" element={<Upload />} />
                            <Route path="/import-history" element={<ImportHistory />} />
                            <Route
                                path="/settings"
                                element={
                                    <Settings
                                        theme={theme}
                                        setTheme={setTheme}
                                    />
                                }
                            />
                        </Route>
                    </Route>

                    {/* Separate admin interface */}
                    <Route element={<RoleProtectedRoute allowedRole="ADMIN" />}>
                        <Route element={<AdminLayout />}>
                            <Route path="/admin" element={<AdminOverview />} />
                            <Route path="/admin/accounts" element={<ManageAccounts />} />
                            <Route path="/admin/reports" element={<UsageReports />} />
                            <Route path="/admin/activity" element={<AdminActivityLogs />} />
                            <Route path="/admin/settings" element={<AdminSystemSettings />} />
              <Route path="/admin/status" element={<ApplicationStatus />} />
                            <Route path="/admin/support" element={<AdminSupport />} />
                        </Route>
                    </Route>
                </Route>
            </Routes>
        </BrowserRouter>
    );
}

export default App;
