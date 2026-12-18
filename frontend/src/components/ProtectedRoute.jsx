import { useEffect, useState } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import {
    AUTH_CHANGE_KEY,
    clearAuthSession
} from '../services/api';

function ProtectedRoute() {
    const [token, setToken] = useState(
        () => sessionStorage.getItem('token')
    );

    useEffect(() => {
        const handleStorageChange = (event) => {
            if (event.key !== AUTH_CHANGE_KEY) {
                return;
            }

            clearAuthSession();
            setToken(null);
        };

        window.addEventListener('storage', handleStorageChange);

        return () => {
            window.removeEventListener('storage', handleStorageChange);
        };
    }, []);

    return token ? <Outlet /> : <Navigate to="/login" replace />;
}

export default ProtectedRoute;
