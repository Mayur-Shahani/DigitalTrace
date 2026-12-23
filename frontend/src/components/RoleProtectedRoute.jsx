import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { getUserProfile } from '../services/authService';

function RoleProtectedRoute({ allowedRole }) {
    const [status, setStatus] = useState('loading');
    const [role, setRole] = useState(null);

    useEffect(() => {
        let active = true;

        const verifyAccount = async () => {
            try {
                const profile = await getUserProfile();

                if (!active) return;

                if (!profile?.is_active) {
                    setStatus('unavailable');
                    return;
                }

                setRole(profile.role);
                setStatus('verified');
            } catch {
                if (active) {
                    setStatus('error');
                }
            }
        };

        verifyAccount();

        return () => {
            active = false;
        };
    }, []);

    if (status === 'loading') {
        return (
            <div className="role-route-loading">
                Verifying account access...
            </div>
        );
    }

    if (status !== 'verified') {
        return <Navigate to="/login" replace />;
    }

    if (role !== allowedRole) {
        return (
            <Navigate
                to={role === 'ADMIN' ? '/admin' : '/'}
                replace
            />
        );
    }

    return <Outlet />;
}

export default RoleProtectedRoute;
