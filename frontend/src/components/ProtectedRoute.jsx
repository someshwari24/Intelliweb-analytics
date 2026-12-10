import { useState, useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import api from "../api";

function ProtectedRoute({ children }) {

    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    const location = useLocation();

    useEffect(() => {

        let active = true;

        async function checkAuthentication() {

            try {

                const response = await api.get("/me");

                console.log("Authentication response:", response.data);

                if (!active) return;

                const userData =
                    response.data?.user ?? response.data;

                if (!userData || typeof userData !== "object") {
                    setError("Invalid authentication response.");
                    return;
                }

                setUser(userData);

            } catch (err) {

                if (!active) return;

                console.error(
                    "Authentication error:",
                    err.response?.status,
                    err.response?.data
                );

                if (err.response?.status === 401) {

                    setUser(null);

                } else {

                    setError(
                        err.response?.data?.message ||
                        "Unable to verify authentication."
                    );

                }

            } finally {

                if (active) {
                    setLoading(false);
                }

            }

        }

        checkAuthentication();

        return () => {
            active = false;
        };

    }, []);

    if (loading) {
        return (
            <div className="text-center mt-5">
                Checking authentication...
            </div>
        );
    }

    if (error) {
        return (
            <div className="alert alert-danger m-4">
                {error}
            </div>
        );
    }

    if (!user) {
        return (
            <Navigate
                to="/login"
                state={{ from: location }}
                replace
            />
        );
    }

    return typeof children === "function"
        ? children(user)
        : children;
}

export default ProtectedRoute;