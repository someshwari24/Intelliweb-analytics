import { useState, useEffect } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";

export default function Dashboard({ user }) {

    const navigate = useNavigate();

    const [websites, setWebsites] = useState([]);
    const [loading, setLoading] = useState(true);
    const [logoutLoading, setLogoutLoading] = useState(false);
    const [error, setError] = useState("");

    // Fetch registered websites
    const loadWebsites = async () => {

        try {

            setLoading(true);
            setError("");

            const response = await api.get("/websites");

            if (Array.isArray(response.data)) {
                setWebsites(response.data);
            } else {
                setError("Invalid website data received");
            }

        } catch (error) {

            setError(
                error.response?.data?.message ||
                "Unable to load website statistics"
            );

        } finally {

            setLoading(false);

        }
    };

    // Load website information when dashboard opens
    useEffect(() => {

        loadWebsites();

    }, []);

    // Calculate website statistics
    const totalWebsites = websites.length;

    const verifiedWebsites = websites.filter(
        website => website.isVerified === true
    ).length;

    const pendingWebsites = totalWebsites - verifiedWebsites;

    // Logout
    const handleLogout = async () => {

        try {

            setLogoutLoading(true);

            await api.post("/logout");

            navigate("/login", { replace: true });

        } catch (error) {

            if ([401, 422].includes(error.response?.status)) {

                navigate("/login", { replace: true });

            } else {

                setError("Logout failed. Please try again.");

            }

        } finally {

            setLogoutLoading(false);

        }
    };

    return (

        <div className="dashboard">

            {/* Navigation Bar */}

            <nav className="dashboard-nav">

                <h3 className="mb-0">
                    IntelliWeb Analytics
                </h3>

                <button
                    className="btn btn-light"
                    onClick={handleLogout}
                    disabled={logoutLoading}
                >
                    {logoutLoading
                        ? "Logging out..."
                        : "Logout"}
                </button>

            </nav>

            <div className="container py-4">

                {/* Welcome Section */}

                <h2>
                    Welcome, {user?.name || "User"}!
                </h2>

                <p className="text-muted">
                    Monitor, analyze and predict your website traffic.
                </p>

                {/* Error Message */}

                {error && (
                    <div className="alert alert-danger">
                        {error}
                    </div>
                )}

                {/* Website Statistics */}

                <div className="row g-3 mb-4">

                    <div className="col-md-4">

                        <div className="metric-card">

                            <h6>Total Websites</h6>

                            <h2>
                                {loading || error
                                    ? "--"
                                    : totalWebsites}
                            </h2>

                        </div>

                    </div>

                    <div className="col-md-4">

                        <div className="metric-card">

                            <h6>Verified Websites</h6>

                            <h2 className="text-success">
                                {loading || error
                                    ? "--"
                                    : verifiedWebsites}
                            </h2>

                        </div>

                    </div>

                    <div className="col-md-4">

                        <div className="metric-card">

                            <h6>Pending Verification</h6>

                            <h2 className="text-warning">
                                {loading || error
                                    ? "--"
                                    : pendingWebsites}
                            </h2>

                        </div>

                    </div>

                </div>

                {/* Traffic Statistics */}

                <div className="row g-3 mb-4">

                    <div className="col-md-3">

                        <div className="metric-card">

                            <h6>Total Visitors</h6>
                            <h2>--</h2>

                        </div>

                    </div>

                    <div className="col-md-3">

                        <div className="metric-card">

                            <h6>Page Views</h6>
                            <h2>--</h2>

                        </div>

                    </div>

                    <div className="col-md-3">

                        <div className="metric-card">

                            <h6>Predicted Traffic</h6>
                            <h2>--</h2>

                        </div>

                    </div>

                    <div className="col-md-3">

                        <div className="metric-card">

                            <h6>Anomalies Detected</h6>
                            <h2>--</h2>

                        </div>

                    </div>

                </div>

                {/* Website Management */}

                <div className="card p-4 mb-4">

                    <h4>Website Management</h4>

                    <p className="text-muted">
                        Register, verify and manage your websites.
                    </p>

                    <div>

                        <Link
                            to="/websites"
                            className="btn btn-primary me-2"
                        >
                            Manage Websites
                        </Link>

                        <button
                            className="btn btn-outline-primary"
                            onClick={loadWebsites}
                            disabled={loading}
                        >
                            {loading
                                ? "Loading..."
                                : "Refresh Statistics"}
                        </button>

                    </div>

                </div>

                {/* Account Information */}

                <div className="card p-4">

                    <h4>Account Information</h4>

                    <p>
                        <strong>Name: </strong>
                        {user?.name}
                    </p>

                    <p>
                        <strong>Username: </strong>
                        {user?.username}
                    </p>

                    <p>
                        <strong>Email: </strong>
                        {user?.email}
                    </p>

                </div>

            </div>

        </div>
    );
}