import { useState, useEffect, useCallback } from "react";

import { Link } from "react-router-dom";

import api from "../api";

import "./Alerts.css";


// ==========================================
// Default summary
// ==========================================

const DEFAULT_SUMMARY = {
    total: 0,
    unread: 0,
    read: 0,
    highSeverity: 0,
    mediumSeverity: 0,
    lowSeverity: 0,
    monitoredWebsites: 0
};

const PAGE_SIZE = 10;

const REFRESH_INTERVAL = 30000;


// ==========================================
// Format date in IST
// ==========================================

function formatDate(value) {

    if (!value) return "--";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "--";
    }

    return date.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
    });
}


// ==========================================
// Format anomaly type
// ==========================================

function formatAnomalyType(type) {

    if (type === "traffic_spike") {
        return "Traffic Spike";
    }

    if (type === "traffic_drop") {
        return "Traffic Drop";
    }

    return "Unknown";
}


// ==========================================
// Format email status
// ==========================================

function formatEmailStatus(status) {

    const statuses = {
        sent: "Sent",
        pending: "Pending",
        sending: "Sending",
        failed: "Failed",
        disabled: "Disabled"
    };

    return statuses[status] || "Unknown";
}


// ==========================================
// Alerts Component
// ==========================================

export default function Alerts() {

    const [alerts, setAlerts] = useState([]);

    const [summary, setSummary] = useState(
        DEFAULT_SUMMARY
    );

    const [websites, setWebsites] = useState([]);

    const [websiteId, setWebsiteId] = useState("");

    const [filter, setFilter] = useState("all");

    const [page, setPage] = useState(1);

    const [totalPages, setTotalPages] = useState(0);

    const [totalRecords, setTotalRecords] = useState(0);

    const [loading, setLoading] = useState(true);

    const [refreshing, setRefreshing] = useState(false);

    const [updating, setUpdating] = useState(false);

    const [error, setError] = useState("");

    const [success, setSuccess] = useState("");

    const [lastUpdated, setLastUpdated] = useState(null);

    const [autoRefresh, setAutoRefresh] = useState(true);

    const [refreshKey, setRefreshKey] = useState(0);

    const [schedulerStatus, setSchedulerStatus] =
        useState(null);


// ==========================================
// Load registered websites
// ==========================================

    useEffect(() => {

        const controller = new AbortController();

        async function loadWebsites() {

            try {

                const response = await api.get(
                    "/websites",
                    {
                        signal: controller.signal
                    }
                );

                const data = response.data;

                const websiteList = Array.isArray(data)
                    ? data
                    : data.websites || [];

                setWebsites(websiteList);

            } catch (err) {

                if (controller.signal.aborted) return;

                console.error(
                    "Unable to load websites:",
                    err
                );

                setError(
                    "Unable to load website filters."
                );
            }
        }

        loadWebsites();

        return () => controller.abort();

    }, []);


// ==========================================
// Load alerts, summary and scheduler status
// ==========================================

    const loadAlerts = useCallback(

        async (signal) => {

            const params = {
                page: page,
                limit: PAGE_SIZE,
                unread: filter === "unread"
            };

            if (websiteId) {
                params.websiteId = websiteId;
            }

            const [
                alertsResponse,
                summaryResponse,
                schedulerResponse
            ] = await Promise.all([

                api.get("/alerts", {
                    params,
                    signal
                }),

                api.get("/alerts/summary", {
                    signal
                }),

                api.get("/alerts/scheduler/status", {
                    signal
                }).catch(() => null)

            ]);

            if (signal.aborted) return;

            const data = alertsResponse.data;

            if (!Array.isArray(data.records)) {
                throw new Error(
                    "Invalid alert response."
                );
            }

            const pages = Number(data.totalPages || 0);

            // Handle an empty last page after
            // marking notifications as read

            if (page > Math.max(1, pages)) {

                setPage(Math.max(1, pages));

                return;
            }

            setAlerts(data.records);

            setTotalRecords(Number(data.total || 0));

            setTotalPages(pages);

            setSummary({
                ...DEFAULT_SUMMARY,
                ...summaryResponse.data
            });

            setSchedulerStatus(
                schedulerResponse?.data || null
            );

            setLastUpdated(new Date());

            setError("");

        },

        [page, filter, websiteId]

    );


// ==========================================
// Initial loading and automatic refresh
// ==========================================

    useEffect(() => {

        const controller = new AbortController();

        let running = false;

        let intervalId;

        async function fetchData(initial = false) {

            if (running || controller.signal.aborted) {
                return;
            }

            running = true;

            if (initial) {
                setLoading(true);
            } else {
                setRefreshing(true);
            }

            try {

                await loadAlerts(controller.signal);

            } catch (err) {

                if (controller.signal.aborted) return;

                console.error(
                    "Unable to retrieve alerts:",
                    err
                );

                setError(
                    err.response?.data?.message ||
                    err.message ||
                    "Unable to retrieve alerts."
                );

            } finally {

                running = false;

                if (!controller.signal.aborted) {

                    setLoading(false);

                    setRefreshing(false);
                }
            }
        }

        fetchData(true);

        if (autoRefresh && !updating) {

            intervalId = setInterval(() => {

                fetchData(false);

            }, REFRESH_INTERVAL);
        }

        return () => {

            controller.abort();

            if (intervalId) {
                clearInterval(intervalId);
            }
        };

    }, [loadAlerts, autoRefresh, refreshKey, updating]);


// ==========================================
// Manual refresh
// ==========================================

    function refreshAlerts() {

        setRefreshKey(previous => previous + 1);
    }


// ==========================================
// Change website filter
// ==========================================

    function handleWebsiteChange(event) {

        setWebsiteId(event.target.value);

        setPage(1);

        setSuccess("");
    }


// ==========================================
// Change alert filter
// ==========================================

    function handleFilterChange(event) {

        setFilter(event.target.value);

        setPage(1);

        setSuccess("");
    }


// ==========================================
// Mark individual alert as read
// ==========================================

    async function markAsRead(alertId) {

        if (updating) return;

        setUpdating(true);

        setError("");

        setSuccess("");

        try {

            const response = await api.patch(
                `/alerts/${alertId}/read`
            );

            setSuccess(
                response.data.message ||
                "Alert marked as read."
            );

            setAlerts(previous =>

                previous.map(alert =>

                    alert._id === alertId

                        ? {
                            ...alert,
                            isRead: true
                        }

                        : alert

                )

            );

            refreshAlerts();

        } catch (err) {

            console.error(err);

            setError(
                err.response?.data?.message ||
                "Unable to mark alert as read."
            );

        } finally {

            setUpdating(false);
        }
    }


// ==========================================
// Mark all alerts as read
// ==========================================

    async function markAllAsRead() {

        if (updating || summary.unread === 0) {
            return;
        }

        setUpdating(true);

        setError("");

        setSuccess("");

        try {

            const response = await api.patch(
                "/alerts/read-all"
            );

            setSuccess(
                `${response.data.updatedCount || 0} alerts marked as read.`
            );

            setAlerts(previous =>

                previous.map(alert => ({
                    ...alert,
                    isRead: true
                }))

            );

            setPage(1);

            refreshAlerts();

        } catch (err) {

            console.error(err);

            setError(
                err.response?.data?.message ||
                "Unable to mark all alerts as read."
            );

        } finally {

            setUpdating(false);
        }
    }


// ==========================================
// Pagination
// ==========================================

    function previousPage() {

        setPage(previous =>
            Math.max(1, previous - 1)
        );
    }

    function nextPage() {

        setPage(previous =>
            Math.min(totalPages, previous + 1)
        );
    }


// ==========================================
// Render Alerts Dashboard
// ==========================================

    return (

        <div className="alerts-page">

            {/* Page Header */}

            <div className="alerts-header">

                <div>

                    <Link
                        to="/dashboard"
                        className="alerts-back-link"
                    >
                        ← Back to Dashboard
                    </Link>

                    <h1>Alerts & Notifications</h1>

                    <p>
                        Monitor unusual website traffic
                        and manage automated notifications.
                    </p>

                </div>

                <Link
                    to={
                        websiteId
                            ? `/alert-settings?websiteId=${websiteId}`
                            : "/alert-settings"
                    }
                    className="btn btn-primary"
                >
                    ⚙ Alert Settings
                </Link>

            </div>


            {/* Error Message */}

            {error && (

                <div
                    className="alert alert-danger"
                    role="alert"
                >
                    {error}
                </div>

            )}


            {/* Success Message */}

            {success && (

                <div
                    className="alert alert-success"
                    role="status"
                >

                    {success}

                    <button
                        type="button"
                        className="btn-close float-end"
                        aria-label="Dismiss message"
                        onClick={() => setSuccess("")}
                    />

                </div>

            )}


            {/* Summary Cards */}

            <div className="alerts-summary-grid">

                <div className="alerts-summary-card">

                    <span className="summary-icon">
                        🔔
                    </span>

                    <h3>Total Alerts</h3>

                    <h2>{summary.total}</h2>

                    <p>All in-app notifications</p>

                </div>


                <div className="alerts-summary-card unread-card">

                    <span className="summary-icon">
                        ✉️
                    </span>

                    <h3>Unread Alerts</h3>

                    <h2>{summary.unread}</h2>

                    <p>Notifications awaiting review</p>

                </div>


                <div className="alerts-summary-card read-card">

                    <span className="summary-icon">
                        ✓
                    </span>

                    <h3>Read Alerts</h3>

                    <h2>{summary.read}</h2>

                    <p>Reviewed notifications</p>

                </div>


                <div className="alerts-summary-card monitoring-card">

                    <span className="summary-icon">
                        🌐
                    </span>

                    <h3>Monitored Websites</h3>

                    <h2>
                        {summary.monitoredWebsites}
                    </h2>

                    <p>Monitoring enabled</p>

                </div>

            </div>


            {/* Severity Summary */}

            <div className="alerts-severity-grid">

                <div className="severity-summary high-summary">

                    <span>High Severity</span>

                    <strong>
                        {summary.highSeverity}
                    </strong>

                </div>


                <div className="severity-summary medium-summary">

                    <span>Medium Severity</span>

                    <strong>
                        {summary.mediumSeverity}
                    </strong>

                </div>


                <div className="severity-summary low-summary">

                    <span>Low Severity</span>

                    <strong>
                        {summary.lowSeverity}
                    </strong>

                </div>

            </div>


            {/* Scheduler Status */}

            <div className="alerts-panel scheduler-panel">

                <div className="scheduler-heading">

                    <h3>Automated Monitoring Status</h3>

                    <span
                        className={
                            schedulerStatus?.running

                                ? "scheduler-badge running"

                                : "scheduler-badge stopped"
                        }
                    >

                        {schedulerStatus === null

                            ? "Unavailable"

                            : schedulerStatus.running

                                ? "Running"

                                : "Stopped"
                        }

                    </span>

                </div>


                <div className="scheduler-details">

                    <div>

                        <span>Monitoring Interval</span>

                        <strong>

                            {schedulerStatus

                                ? `${schedulerStatus.monitoringIntervalMinutes} minutes`

                                : "--"
                            }

                        </strong>

                    </div>


                    <div>

                        <span>Email Service</span>

                        <strong>

                            {schedulerStatus === null

                                ? "Unknown"

                                : schedulerStatus.emailConfigured

                                    ? "Configured"

                                    : "Not Configured"
                            }

                        </strong>

                    </div>


                    <div>

                        <span>Last Dashboard Refresh</span>

                        <strong>

                            {formatDate(lastUpdated)}

                        </strong>

                    </div>

                </div>

            </div>


            {/* Alerts Panel */}

            <div className="alerts-panel">

                <div className="alerts-panel-heading">

                    <div>

                        <h3>Notification History</h3>

                        <p>
                            {totalRecords} matching notifications
                        </p>

                    </div>

                    <div className="alerts-actions">

                        <button
                            className="btn btn-outline-primary"
                            onClick={refreshAlerts}
                            disabled={
                                loading ||
                                refreshing ||
                                updating
                            }
                        >

                            {refreshing
                                ? "Refreshing..."
                                : "↻ Refresh"
                            }

                        </button>


                        <button
                            className="btn btn-primary"
                            onClick={markAllAsRead}
                            disabled={
                                updating ||
                                summary.unread === 0
                            }
                            title="Mark alerts across all your websites as read"
                        >

                            Mark All as Read

                        </button>

                    </div>

                </div>


                {/* Filters */}

                <div className="alerts-filters">

                    <div className="alerts-filter-group">

                        <label htmlFor="website-filter">
                            Website
                        </label>

                        <select
                            id="website-filter"
                            className="form-select"
                            value={websiteId}
                            onChange={handleWebsiteChange}
                        >

                            <option value="">
                                All Websites
                            </option>

                            {websites.map(website => (

                                <option
                                    key={website._id}
                                    value={website._id}
                                >

                                    {website.websiteName}

                                </option>

                            ))}

                        </select>

                    </div>


                    <div className="alerts-filter-group">

                        <label htmlFor="alert-filter">
                            Alert Status
                        </label>

                        <select
                            id="alert-filter"
                            className="form-select"
                            value={filter}
                            onChange={handleFilterChange}
                        >

                            <option value="all">
                                All Alerts
                            </option>

                            <option value="unread">
                                Unread Alerts
                            </option>

                        </select>

                    </div>


                    <div className="auto-refresh-control">

                        <label>

                            <input
                                type="checkbox"
                                checked={autoRefresh}
                                onChange={event =>
                                    setAutoRefresh(
                                        event.target.checked
                                    )
                                }
                            />

                            Auto-refresh (30 seconds)

                        </label>

                    </div>

                </div>


                {/* Loading State */}

                {loading ? (

                    <div className="alerts-loading">

                        <div
                            className="spinner-border text-primary"
                            role="status"
                        >
                            <span className="visually-hidden">
                                Loading
                            </span>
                        </div>

                        <p>Loading notifications...</p>

                    </div>

                ) : error && alerts.length === 0 ? (

                    <div className="alerts-empty">

                        <h3>Unable to load notifications</h3>

                        <button
                            className="btn btn-outline-primary"
                            onClick={refreshAlerts}
                        >
                            Try Again
                        </button>

                    </div>

                ) : alerts.length === 0 ? (

                    /* Empty State */

                    <div className="alerts-empty">

                        <div className="empty-icon">
                            🔔
                        </div>

                        <h3>

                            {filter === "unread"

                                ? "No unread notifications"

                                : "No notifications found"
                            }

                        </h3>

                        <p>

                            {filter === "unread"

                                ? "You are all caught up."

                                : "Notifications will appear here when automated monitoring detects qualifying traffic anomalies."
                            }

                        </p>

                        <Link
                            to={
                                websiteId

                                    ? `/alert-settings?websiteId=${websiteId}`

                                    : "/alert-settings"
                            }
                            className="btn btn-outline-primary"
                        >

                            Configure Alert Settings

                        </Link>

                    </div>

                ) : (

                    /* Notification List */

                    <div className="alerts-list">

                        {alerts.map(alert => (

                            <article
                                key={alert._id}
                                className={
                                    `notification-card ${
                                        alert.isRead
                                            ? "notification-read"
                                            : "notification-unread"
                                    }`
                                }
                            >

                                <div className="notification-top">

                                    <div className="notification-title-section">

                                        <div
                                            className={
                                                `notification-type-icon ${
                                                    alert.anomalyType ===
                                                    "traffic_spike"

                                                        ? "spike-icon"

                                                        : "drop-icon"
                                                }`
                                            }
                                        >

                                            {alert.anomalyType ===
                                            "traffic_spike"

                                                ? "↗"

                                                : "↘"
                                            }

                                        </div>


                                        <div>

                                            <h4>
                                                {alert.title}
                                            </h4>

                                            <span className="notification-website">

                                                {alert.websiteName}

                                            </span>

                                        </div>

                                    </div>


                                    <div className="notification-badges">

                                        {!alert.isRead && (

                                            <span className="unread-badge">
                                                New
                                            </span>

                                        )}

                                        <span
                                            className={
                                                `severity-badge severity-${
                                                    alert.severity || "unknown"
                                                }`
                                            }
                                        >

                                            {alert.severity || "Unknown"}

                                        </span>

                                    </div>

                                </div>


                                {/* Notification Message */}

                                <p className="notification-message">

                                    {alert.message}

                                </p>


                                {/* Traffic Information */}

                                <div className="notification-metrics">

                                    <div>

                                        <span>Actual Traffic</span>

                                        <strong>
                                            {alert.pageViews ?? "--"}
                                        </strong>

                                    </div>


                                    <div>

                                        <span>Expected Traffic</span>

                                        <strong>

                                            {alert.expectedTraffic ?? "--"}

                                        </strong>

                                    </div>


                                    <div>

                                        <span>Anomaly Type</span>

                                        <strong>

                                            {formatAnomalyType(
                                                alert.anomalyType
                                            )}

                                        </strong>

                                    </div>


                                    <div>

                                        <span>Detection Mode</span>

                                        <strong className="capitalize">

                                            {alert.detectionType}

                                        </strong>

                                    </div>

                                </div>


                                {/* Notification Metadata */}

                                <div className="notification-meta">

                                    <span>

                                        Period start:{" "}

                                        {formatDate(
                                            alert.periodStart
                                        )} IST

                                    </span>

                                    <span>

                                        Alert created:{" "}

                                        {formatDate(
                                            alert.createdAt
                                        )} IST

                                    </span>

                                    <span
                                        className={
                                            `email-status email-${
                                                alert.emailStatus || "unknown"
                                            }`
                                        }
                                    >

                                        Email:{" "}

                                        {formatEmailStatus(
                                            alert.emailStatus
                                        )}

                                    </span>

                                </div>


                                {/* Notification Actions */}

                                <div className="notification-actions">

                                    <Link
                                        to={
                                            `/analytics?websiteId=${alert.websiteId}`
                                        }
                                        className="btn btn-sm btn-outline-primary"
                                    >

                                        View Analytics

                                    </Link>


                                    <Link
                                        to={
                                            `/anomalies?websiteId=${alert.websiteId}`
                                        }
                                        className="btn btn-sm btn-outline-secondary"
                                    >

                                        View Anomalies

                                    </Link>


                                    {!alert.isRead ? (

                                        <button
                                            className="btn btn-sm btn-success"
                                            disabled={updating}
                                            onClick={() =>
                                                markAsRead(alert._id)
                                            }
                                        >

                                            ✓ Mark as Read

                                        </button>

                                    ) : (

                                        <span className="read-label">

                                            ✓ Read

                                        </span>

                                    )}

                                </div>

                            </article>

                        ))}

                    </div>

                )}


                {/* Pagination */}

                {!loading && totalPages > 0 && (

                    <div className="alerts-pagination">

                        <button
                            className="btn btn-outline-primary"
                            disabled={
                                page <= 1 ||
                                updating ||
                                refreshing
                            }
                            onClick={previousPage}
                        >

                            ← Previous

                        </button>


                        <span>

                            Page {page} of {totalPages}

                        </span>


                        <button
                            className="btn btn-outline-primary"
                            disabled={
                                page >= totalPages ||
                                updating ||
                                refreshing
                            }
                            onClick={nextPage}
                        >

                            Next →

                        </button>

                    </div>

                )}

            </div>

        </div>
    );
}