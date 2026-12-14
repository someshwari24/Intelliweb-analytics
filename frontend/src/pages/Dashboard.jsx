import { useState, useEffect, useCallback } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";

const REFRESH_INTERVAL = 30000;

const DEFAULT_ALERT_SUMMARY = {
    total: null,
    unread: null,
    read: null,
    monitoredWebsites: null,
    highSeverity: null,
    mediumSeverity: null,
    lowSeverity: null
};

// ==========================================
// Reusable Metric Card
// ==========================================

function MetricCard({ title, value, color, description }) {

    return (
        <div className="col-xl-3 col-md-6 mb-3">

            <div className="card metric-card h-100 shadow-sm border-0">

                <div className="card-body">

                    <h6 className="text-muted">
                        {title}
                    </h6>

                    <h2 className={`fw-bold ${color || ""}`}>
                        {value ?? "--"}
                    </h2>

                    <small className="text-muted">
                        {description}
                    </small>

                </div>

            </div>

        </div>
    );
}

// ==========================================
// Reusable Feature Card
// ==========================================

function FeatureCard({
    icon,
    title,
    description,
    path,
    buttonText,
    color = "primary"
}) {

    return (

        <div className="col-lg-4 col-md-6">

            <div className="card h-100 shadow-sm border-0">

                <div className="card-body p-4 d-flex flex-column">

                    <div className="fs-2 mb-3">
                        {icon}
                    </div>

                    <h5 className="fw-bold">
                        {title}
                    </h5>

                    <p className="text-muted">
                        {description}
                    </p>

                    <Link
                        to={path}
                        className={`btn btn-${color} mt-auto`}
                    >
                        {buttonText}
                    </Link>

                </div>

            </div>

        </div>

    );

}

// ==========================================
// Main Dashboard Component
// ==========================================

export default function Dashboard({ user }) {

    const navigate = useNavigate();

    // Website state

    const [websites, setWebsites] = useState([]);

    const [pendingWebsites, setPendingWebsites] = useState([]);

    // Traffic state

    const [totalVisitors, setTotalVisitors] = useState(null);

    const [totalPageViews, setTotalPageViews] = useState(null);

    const [totalSessions, setTotalSessions] = useState(null);

    const [todayPageViews, setTodayPageViews] = useState(null);

    // Anomaly state

    const [anomalyCount, setAnomalyCount] = useState(null);

    // Alert state

    const [alertSummary, setAlertSummary] = useState({
        ...DEFAULT_ALERT_SUMMARY
    });

    // Scheduler state

    const [schedulerStatus, setSchedulerStatus] = useState(null);

    // UI state

    const [loading, setLoading] = useState(true);

    const [trafficLoading, setTrafficLoading] = useState(true);

    const [alertLoading, setAlertLoading] = useState(true);

    const [logoutLoading, setLogoutLoading] = useState(false);

    // Error state

    const [error, setError] = useState("");

    const [trafficError, setTrafficError] = useState("");

    const [anomalyError, setAnomalyError] = useState("");

    const [alertError, setAlertError] = useState("");

    const [pendingError, setPendingError] = useState("");

    const [lastAlertRefresh, setLastAlertRefresh] = useState(null);

    const [refreshKey, setRefreshKey] = useState(0);

    // ==========================================
    // Website Statistics
    // ==========================================

    const verifiedWebsites = websites.filter(
        website => website.isVerified === true
    );

    const totalWebsites = verifiedWebsites.length;

    const verifiedCount = verifiedWebsites.length;

    const pendingCount = pendingWebsites.length;

    // ==========================================
    // Load Dashboard Statistics
    // ==========================================

    const loadDashboard = useCallback(async (signal) => {

        setLoading(true);
        setTrafficLoading(true);

        setError("");
        setTrafficError("");
        setAnomalyError("");
        setPendingError("");

        setTotalVisitors(null);
        setTotalPageViews(null);
        setTotalSessions(null);
        setTodayPageViews(null);
        setAnomalyCount(null);

        let verified = [];

        try {

            const [
                verifiedResult,
                pendingResult
            ] = await Promise.allSettled([

                api.get("/websites", {
                    signal
                }),

                api.get("/websites/pending", {
                    signal
                })

            ]);

            if (signal.aborted) return;

            // Load verified websites

            if (verifiedResult.status === "rejected") {

                throw verifiedResult.reason;

            }

            const verifiedData = verifiedResult.value.data;

            const websiteList = Array.isArray(verifiedData)

                ? verifiedData

                : verifiedData?.websites;

            if (!Array.isArray(websiteList)) {

                throw new Error("Invalid website response.");

            }

            verified = websiteList.filter(
                website => website.isVerified === true
            );

            setWebsites(verified);

            // Load pending websites

            if (pendingResult.status === "fulfilled") {

                const pendingData = pendingResult.value.data;

                const pendingList = Array.isArray(pendingData)

                    ? pendingData

                    : pendingData?.websites;

                if (Array.isArray(pendingList)) {

                    setPendingWebsites(

                        pendingList.filter(
                            website => website.isVerified !== true
                        )

                    );

                } else {

                    setPendingWebsites([]);

                    setPendingError(
                        "Invalid pending website response."
                    );

                }

            } else {

                setPendingWebsites([]);

                setPendingError(
                    "Unable to retrieve pending websites."
                );

            }

        } catch (err) {

            if (signal.aborted) return;

            console.error("Website loading failed:", err);

            setError(
                err.response?.data?.message ||
                err.message ||
                "Unable to retrieve verified websites."
            );

            setTrafficLoading(false);

            return;

        } finally {

            if (!signal.aborted) {

                setLoading(false);

            }

        }

        // ==========================================
        // No Verified Websites
        // ==========================================

        if (verified.length === 0) {

            setTotalVisitors(0);
            setTotalPageViews(0);
            setTotalSessions(0);
            setTodayPageViews(0);
            setAnomalyCount(0);
            setTrafficLoading(false);

            return;

        }

        // ==========================================
        // Load Traffic Statistics
        // ==========================================

        async function loadTraffic() {

            try {

                const responses = await Promise.all(

                    verified.map(website =>

                        api.get(
                            `/traffic/${website._id}/summary`,
                            { signal }
                        )

                    )

                );

                if (signal.aborted) return;

                let visitors = 0;

                let pageViews = 0;

                let sessions = 0;

                let todayViews = 0;

                responses.forEach(response => {

                    const summary =
                        response.data.summary || response.data;

                    const fields = [

                        "uniqueVisitors",

                        "totalPageViews",

                        "totalSessions",

                        "todayPageViews"

                    ];

                    fields.forEach(field => {

                        if (
                            summary[field] == null ||
                            !Number.isFinite(Number(summary[field]))
                        ) {

                            throw new Error(
                                `Invalid traffic field: ${field}`
                            );

                        }

                    });

                    visitors += Number(summary.uniqueVisitors);

                    pageViews += Number(summary.totalPageViews);

                    sessions += Number(summary.totalSessions);

                    todayViews += Number(summary.todayPageViews);

                });

                setTotalVisitors(visitors);

                setTotalPageViews(pageViews);

                setTotalSessions(sessions);

                setTodayPageViews(todayViews);

            } catch (err) {

                if (signal.aborted) return;

                console.error("Traffic loading failed:", err);

                setTrafficError(
                    "Unable to retrieve complete traffic statistics."
                );

            } finally {

                if (!signal.aborted) {

                    setTrafficLoading(false);

                }

            }

        }

        // ==========================================
        // Load Unresolved Anomaly Count
        // ==========================================

        async function loadAnomalies() {

            try {

                const responses = await Promise.all(

                    verified.map(website =>

                        api.get(
                            `/anomalies/${website._id}/summary`,
                            { signal }
                        )

                    )

                );

                if (signal.aborted) return;

                const unresolved = responses.reduce(

                    (total, response) => {

                        const value = response.data.unresolved;

                        if (
                            value == null ||
                            !Number.isFinite(Number(value))
                        ) {

                            throw new Error(
                                "Invalid anomaly summary."
                            );

                        }

                        return total + Number(value);

                    },

                    0

                );

                setAnomalyCount(unresolved);

            } catch (err) {

                if (signal.aborted) return;

                console.error("Anomaly loading failed:", err);

                setAnomalyError(
                    "Unable to retrieve anomaly statistics."
                );

                setAnomalyCount(null);

            }

        }

        await Promise.all([

            loadTraffic(),

            loadAnomalies()

        ]);

    }, []);

    // ==========================================
    // Load Alert Summary and Scheduler
    // ==========================================

    const loadAlertStatistics = useCallback(async (signal) => {

        setAlertLoading(true);

        setAlertError("");

        try {

            const [

                summaryResult,

                schedulerResult

            ] = await Promise.allSettled([

                api.get("/alerts/summary", {
                    signal
                }),

                api.get("/alerts/scheduler/status", {
                    signal
                })

            ]);

            if (signal.aborted) return;

            // Alert Summary

            if (summaryResult.status === "fulfilled") {

                const data = summaryResult.value.data;

                if (
                    data.total == null ||
                    data.unread == null ||
                    data.monitoredWebsites == null
                ) {

                    setAlertError(
                        "Invalid alert summary response."
                    );

                } else {

                    setAlertSummary({

                        ...DEFAULT_ALERT_SUMMARY,

                        ...data

                    });

                    setLastAlertRefresh(new Date());

                }

            } else {

                console.error(

                    "Alert summary failed:",

                    summaryResult.reason

                );

                setAlertError(
                    "Unable to refresh alert statistics."
                );

            }

            // Scheduler Status

            if (schedulerResult.status === "fulfilled") {

                setSchedulerStatus(
                    schedulerResult.value.data
                );

            } else {

                console.error(

                    "Scheduler status failed:",

                    schedulerResult.reason

                );

                setSchedulerStatus(null);

            }

        } finally {

            if (!signal.aborted) {

                setAlertLoading(false);

            }

        }

    }, []);

    // ==========================================
    // Initial Dashboard Loading
    // ==========================================

    useEffect(() => {

        const controller = new AbortController();

        loadDashboard(controller.signal);

        return () => controller.abort();

    }, [loadDashboard, refreshKey]);

    // ==========================================
    // Automatic Alert Refresh
    // ==========================================

    useEffect(() => {

        const controller = new AbortController();

        let running = false;

        async function refreshAlerts() {

            if (running || controller.signal.aborted) {

                return;

            }

            running = true;

            try {

                await loadAlertStatistics(
                    controller.signal
                );

            } finally {

                running = false;

            }

        }

        refreshAlerts();

        const intervalId = setInterval(

            refreshAlerts,

            REFRESH_INTERVAL

        );

        return () => {

            clearInterval(intervalId);

            controller.abort();

        };

    }, [loadAlertStatistics, refreshKey]);

    // ==========================================
    // Manual Dashboard Refresh
    // ==========================================

    function refreshDashboard() {

        setRefreshKey(previous => previous + 1);

    }

    // ==========================================
    // Format Date in IST
    // ==========================================

    function formatDate(value) {

        if (!value) return "Not available";

        return new Date(value).toLocaleString("en-IN", {

            timeZone: "Asia/Kolkata",

            day: "2-digit",

            month: "short",

            year: "numeric",

            hour: "2-digit",

            minute: "2-digit",

            second: "2-digit",

            hour12: true

        }) + " IST";

    }

    // ==========================================
    // Logout
    // ==========================================

    async function handleLogout() {

        if (logoutLoading) return;

        setLogoutLoading(true);

        setError("");

        try {

            await api.post("/logout");

            navigate("/login", {
                replace: true
            });

        } catch (err) {

            if (err.response?.status === 401) {

                navigate("/login", {
                    replace: true
                });

                return;

            }

            console.error("Logout failed:", err);

            setError(
                err.response?.data?.message ||
                "Unable to logout. Please try again."
            );

        } finally {

            setLogoutLoading(false);

        }

    }

    // ==========================================
    // Render Dashboard
    // ==========================================

    return (

        <div
            className="dashboard"
            style={{
                minHeight: "100vh",
                background: "#f5f7fb"
            }}
        >

            {/* Navigation Bar */}

            <nav
                className="dashboard-nav d-flex justify-content-between align-items-center flex-wrap gap-3 p-3"
                style={{
                    background: "#6366f1",
                    color: "white"
                }}
            >

                <h3 className="m-0">
                    IntelliWeb Analytics
                </h3>

                <div className="d-flex align-items-center gap-3">

                    <Link
                        to="/alerts"
                        className="btn btn-light position-relative"
                    >

                        🔔 Alerts

                        {Number(alertSummary.unread) > 0 && (

                            <span className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger">

                                {alertSummary.unread > 99

                                    ? "99+"

                                    : alertSummary.unread}

                                <span className="visually-hidden">
                                    unread alerts
                                </span>

                            </span>

                        )}

                    </Link>

                    <button
                        className="btn btn-outline-light"
                        onClick={handleLogout}
                        disabled={logoutLoading}
                    >

                        {logoutLoading

                            ? "Logging out..."

                            : "Logout"}

                    </button>

                </div>

            </nav>

            <div className="container py-4">

                {/* Welcome Section */}

                <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">

                    <div>

                        <h2 className="fw-bold">

                            Welcome, {user?.name || user?.username || "User"}!

                        </h2>

                        <p className="text-muted mb-0">

                            Monitor website traffic, predict future trends,
                            detect anomalies and receive automated alerts.

                        </p>

                    </div>

                    <button
                        className="btn btn-outline-primary"
                        onClick={refreshDashboard}
                        disabled={
                            loading ||
                            trafficLoading ||
                            alertLoading
                        }
                    >

                        {loading || trafficLoading

                            ? "Refreshing..."

                            : "↻ Refresh Dashboard"}

                    </button>

                </div>

                {/* Error Messages */}

                {error && (

                    <div className="alert alert-danger">
                        {error}
                    </div>

                )}

                {pendingError && (

                    <div className="alert alert-warning">
                        {pendingError}
                    </div>

                )}

                {trafficError && (

                    <div className="alert alert-warning">
                        {trafficError}
                    </div>

                )}

                {anomalyError && (

                    <div className="alert alert-warning">
                        {anomalyError}
                    </div>

                )}

                {alertError && (

                    <div className="alert alert-warning">

                        {alertError}

                        {" "}Previously loaded values may be outdated.

                    </div>

                )}

                {/* Unread Alert Banner */}

                {Number(alertSummary.unread) > 0 && (

                    <div className="alert alert-warning d-flex justify-content-between align-items-center flex-wrap gap-3">

                        <div>

                            <strong>

                                🔔 You have {alertSummary.unread} unread
                                notification(s).

                            </strong>

                            <p className="mb-0 mt-1">

                                Review your latest website traffic alerts.

                            </p>

                        </div>

                        <Link
                            to="/alerts"
                            className="btn btn-warning"
                        >
                            View Alerts
                        </Link>

                    </div>

                )}

                {/* Pending Website Banner */}

                {!loading &&
                    !pendingError &&
                    pendingCount > 0 && (

                    <div className="alert alert-warning d-flex justify-content-between align-items-center flex-wrap gap-3">

                        <div>

                            <strong>

                                {pendingCount} website(s) awaiting verification.

                            </strong>

                            <p className="mb-0 mt-1">

                                Install the tracking code and verify your
                                websites to start collecting traffic.

                            </p>

                        </div>

                        <Link
                            to="/websites"
                            className="btn btn-warning"
                        >

                            Complete Verification

                        </Link>

                    </div>

                )}

                {/* Website Statistics */}

                <h4 className="fw-bold mb-3">
                    Website Overview
                </h4>

                <div className="row">

                    <MetricCard
                        title="Total Websites"
                        value={
                            loading || error
                                ? "--"
                                : totalWebsites
                        }
                        color="text-primary"
                        description="Successfully registered websites"
                    />

                    <MetricCard
                        title="Verified Websites"
                        value={
                            loading || error
                                ? "--"
                                : verifiedCount
                        }
                        color="text-success"
                        description="Websites ready for analytics"
                    />

                    <MetricCard
                        title="Pending Verification"
                        value={
                            loading || error || pendingError
                                ? "--"
                                : pendingCount
                        }
                        color="text-warning"
                        description="Websites awaiting verification"
                    />

                    <MetricCard
                        title="Monitored Websites"
                        value={alertSummary.monitoredWebsites}
                        color="text-info"
                        description="Automated monitoring enabled"
                    />

                </div>

                {/* No Verified Websites */}

                {!loading &&
                    !error &&
                    verifiedCount === 0 && (

                    <div className="card shadow-sm border-0 mb-4">

                        <div className="card-body text-center p-5">

                            <div className="display-5 mb-3">
                                🌐
                            </div>

                            <h4 className="fw-bold">
                                No Verified Websites Yet
                            </h4>

                            <p className="text-muted">

                                Add a website, generate tracking code
                                and verify ownership to start monitoring.

                            </p>

                            <Link
                                to="/websites"
                                className="btn btn-primary"
                            >

                                Add or Verify Website

                            </Link>

                        </div>

                    </div>

                )}

                {/* Traffic Statistics */}

                <h4 className="fw-bold mt-4 mb-3">
                    Traffic Overview
                </h4>

                <div className="row">

                    <MetricCard
                        title="Total Site Visitors"
                        value={
                            trafficLoading
                                ? "--"
                                : totalVisitors
                        }
                        color="text-primary"
                        description="Sum of unique visitors per website"
                    />

                    <MetricCard
                        title="Total Page Views"
                        value={
                            trafficLoading
                                ? "--"
                                : totalPageViews
                        }
                        color="text-success"
                        description="All recorded page views"
                    />

                    <MetricCard
                        title="Total Sessions"
                        value={
                            trafficLoading
                                ? "--"
                                : totalSessions
                        }
                        color="text-info"
                        description="Sum of website sessions"
                    />

                    <MetricCard
                        title="Today's Page Views"
                        value={
                            trafficLoading
                                ? "--"
                                : todayPageViews
                        }
                        color="text-primary"
                        description="Page views during the current UTC day"
                    />

                </div>

                {/* AI and Alert Statistics */}

                <h4 className="fw-bold mt-4 mb-3">
                    AI Monitoring & Alerts
                </h4>

                <div className="row">

                    <MetricCard
                        title="Unresolved Anomalies"
                        value={anomalyCount}
                        color={
                            anomalyCount > 0

                                ? "text-danger"

                                : anomalyCount === 0

                                    ? "text-success"

                                    : "text-muted"
                        }
                        description="Anomalies awaiting resolution"
                    />

                    <MetricCard
                        title="Total Alerts"
                        value={alertSummary.total}
                        color="text-primary"
                        description="Total in-app notifications"
                    />

                    <MetricCard
                        title="Unread Alerts"
                        value={alertSummary.unread}
                        color={
                            alertSummary.unread > 0

                                ? "text-danger"

                                : alertSummary.unread === 0

                                    ? "text-success"

                                    : "text-muted"
                        }
                        description="Notifications awaiting review"
                    />

                    <MetricCard
                        title="High Severity Alerts"
                        value={alertSummary.highSeverity}
                        color="text-danger"
                        description="Major traffic deviations"
                    />

                </div>

                {/* Automated Monitoring Status */}

                <div className="card shadow-sm border-0 mt-4 mb-4">

                    <div className="card-body p-4">

                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">

                            <h4 className="fw-bold mb-0">

                                ⚡ Automated Monitoring Status

                            </h4>

                            <span
                                className={`badge ${

                                    schedulerStatus === null

                                        ? "bg-secondary"

                                        : schedulerStatus.running

                                            ? "bg-success"

                                            : "bg-danger"

                                }`}
                            >

                                {schedulerStatus === null

                                    ? "Unavailable"

                                    : schedulerStatus.running

                                        ? "Running"

                                        : "Stopped"}

                            </span>

                        </div>

                        <div className="row g-3">

                            {/* Monitoring Interval */}

                            <div className="col-lg-3 col-md-6">

                                <div className="bg-light border rounded p-3 h-100">

                                    <small className="text-muted">
                                        Monitoring Interval
                                    </small>

                                    <h5 className="mt-2 mb-0">

                                        {schedulerStatus?.monitoringIntervalMinutes != null

                                            ? `${schedulerStatus.monitoringIntervalMinutes} minutes`

                                            : "--"}

                                    </h5>

                                </div>

                            </div>

                            {/* Detection Algorithm */}

                            <div className="col-lg-3 col-md-6">

                                <div className="bg-light border rounded p-3 h-100">

                                    <small className="text-muted">
                                        Detection Algorithm
                                    </small>

                                    <h5 className="mt-2 mb-0">

                                        Isolation Forest

                                    </h5>

                                </div>

                            </div>

                            {/* Email Service */}

                            <div className="col-lg-3 col-md-6">

                                <div className="bg-light border rounded p-3 h-100">

                                    <small className="text-muted">
                                        Email Service
                                    </small>

                                    <h5
                                        className={`mt-2 mb-0 ${

                                            schedulerStatus?.emailConfigured

                                                ? "text-success"

                                                : "text-muted"

                                        }`}
                                    >

                                        {schedulerStatus === null

                                            ? "Unknown"

                                            : schedulerStatus.emailConfigured

                                                ? "Configured"

                                                : "Not Configured"}

                                    </h5>

                                </div>

                            </div>

                            {/* Monitored Websites */}

                            <div className="col-lg-3 col-md-6">

                                <div className="bg-light border rounded p-3 h-100">

                                    <small className="text-muted">
                                        Monitored Websites
                                    </small>

                                    <h5 className="mt-2 mb-0 text-primary">

                                        {alertSummary.monitoredWebsites ?? "--"}

                                    </h5>

                                </div>

                            </div>

                        </div>

                        {/* Scheduler Warning */}

                        {schedulerStatus &&
                            !schedulerStatus.running && (

                            <div className="alert alert-warning mt-3 mb-0">

                                The background scheduler is stopped.
                                Automated monitoring will not execute
                                until the scheduler starts.

                            </div>

                        )}

                        {/* Last Refresh */}

                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mt-4">

                            <small className="text-muted">

                                {alertLoading

                                    ? "Refreshing alert statistics..."

                                    : `Last alert refresh: ${formatDate(lastAlertRefresh)}`}

                                <br />

                                Alert statistics refresh every 30 seconds.

                            </small>

                            <Link
                                to="/alert-settings"
                                className="btn btn-primary"
                            >

                                ⚙ Configure Monitoring

                            </Link>

                        </div>

                    </div>

                </div>

                {/* Verified Websites List */}

                {verifiedWebsites.length > 0 && (

                    <div className="card shadow-sm border-0 mt-4 mb-4">

                        <div className="card-body p-4">

                            <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">

                                <h4 className="fw-bold mb-0">
                                    My Websites
                                </h4>

                                <Link
                                    to="/websites"
                                    className="btn btn-outline-primary"
                                >

                                    Manage Websites

                                </Link>

                            </div>

                            <div className="table-responsive">

                                <table className="table table-hover align-middle">

                                    <thead>

                                        <tr>

                                            <th>Website Name</th>

                                            <th>Category</th>

                                            <th>Status</th>

                                            <th>Action</th>

                                        </tr>

                                    </thead>

                                    <tbody>

                                        {verifiedWebsites.map(website => (

                                            <tr key={website._id}>

                                                <td>

                                                    <strong>
                                                        {website.websiteName}
                                                    </strong>

                                                    <div>

                                                        <a
                                                            href={website.websiteUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="small text-break"
                                                        >

                                                            {website.websiteUrl}

                                                        </a>

                                                    </div>

                                                </td>

                                                <td>
                                                    {website.category}
                                                </td>

                                                <td>

                                                    <span className="badge bg-success">
                                                        Verified
                                                    </span>

                                                </td>

                                                <td>

                                                    <Link
                                                        to={`/analytics?websiteId=${website._id}`}
                                                        className="btn btn-sm btn-primary"
                                                    >

                                                        View Analytics

                                                    </Link>

                                                </td>

                                            </tr>

                                        ))}

                                    </tbody>

                                </table>

                            </div>

                        </div>

                    </div>

                )}

                {/* Dashboard Feature Cards */}

                <h4 className="fw-bold mt-4 mb-3">

                    Application Features

                </h4>

                <div className="row g-4">

                    {/* Website Management */}

                    <FeatureCard
                        icon="🌐"
                        title="Website Management"
                        description="Generate tracking codes, verify website ownership and manage verified websites."
                        path="/websites"
                        buttonText="Manage Websites"
                        color="primary"
                    />

                    {/* Traffic Analytics */}

                    <FeatureCard
                        icon="📊"
                        title="Traffic Analytics"
                        description="Analyze visitors, page views, sessions, browsers and devices."
                        path="/analytics"
                        buttonText="View Analytics"
                        color="primary"
                    />

                    {/* Traffic Prediction */}

                    <FeatureCard
                        icon="📈"
                        title="AI Traffic Prediction"
                        description="Forecast hourly, daily and monthly website traffic using Random Forest."
                        path="/prediction"
                        buttonText="Predict Traffic"
                        color="success"
                    />

                    {/* Anomaly Detection */}

                    <FeatureCard
                        icon="🤖"
                        title="AI Anomaly Detection"
                        description="Detect unusual traffic spikes and drops using Isolation Forest."
                        path="/anomalies"
                        buttonText="Detect Anomalies"
                        color="danger"
                    />

                    {/* Alerts and Notifications */}

                    <div className="col-lg-4 col-md-6">

                        <div className="card h-100 shadow-sm border-0">

                            <div className="card-body p-4 d-flex flex-column">

                                <div className="d-flex justify-content-between align-items-center mb-3">

                                    <span className="fs-2">
                                        🔔
                                    </span>

                                    {Number(alertSummary.unread) > 0 && (

                                        <span className="badge bg-danger">

                                            {alertSummary.unread} Unread

                                        </span>

                                    )}

                                </div>

                                <h5 className="fw-bold">

                                    Alerts & Notifications

                                </h5>

                                <p className="text-muted">

                                    View automated anomaly alerts,
                                    notification history and email status.

                                </p>

                                <Link
                                    to="/alerts"
                                    className="btn btn-warning mt-auto"
                                >

                                    View Notifications

                                </Link>

                            </div>

                        </div>

                    </div>

                    {/* Alert Settings */}

                    <FeatureCard
                        icon="⚙️"
                        title="Alert Settings"
                        description="Configure automated monitoring, anomaly sensitivity, severity and notification channels."
                        path="/alert-settings"
                        buttonText="Configure Alerts"
                        color="primary"
                    />

                </div>

                {/* Account Information */}

                <div className="card shadow-sm border-0 mt-4 mb-4">

                    <div className="card-body p-4">

                        <h4 className="fw-bold mb-4">

                            Account Information

                        </h4>

                        <div className="row g-3">

                            <div className="col-md-4">

                                <small className="text-muted">
                                    Full Name
                                </small>

                                <p className="fw-semibold mt-1">

                                    {user?.name || "--"}

                                </p>

                            </div>

                            <div className="col-md-4">

                                <small className="text-muted">
                                    Username
                                </small>

                                <p className="fw-semibold mt-1">

                                    {user?.username || "--"}

                                </p>

                            </div>

                            <div className="col-md-4">

                                <small className="text-muted">
                                    Email Address
                                </small>

                                <p className="fw-semibold mt-1 text-break">

                                    {user?.email || "--"}

                                </p>

                            </div>

                        </div>

                    </div>

                </div>

                {/* Footer */}

                <footer className="text-center text-muted py-3">

                    IntelliWeb Analytics

                    <br />

                    <small>

                        AI-Powered Web Traffic Analysis
                        & Predictive Monitoring System

                    </small>

                </footer>

            </div>

        </div>

    );

}