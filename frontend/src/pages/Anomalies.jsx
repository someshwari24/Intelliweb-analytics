import { useState, useEffect, useCallback } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "../api";

import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Title,
    Tooltip,
    Legend
} from "chart.js";

import { Line } from "react-chartjs-2";

import "./Anomalies.css";


// ==========================================
// Register Chart.js Components
// ==========================================

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Title,
    Tooltip,
    Legend
);


// ==========================================
// Detection Configuration
// ==========================================

const CONFIG = {
    hourly: {
        label: "Hourly",
        minimum: "72 completed hours"
    },
    daily: {
        label: "Daily",
        minimum: "14 completed days"
    },
    monthly: {
        label: "Monthly",
        minimum: "12 completed months"
    }
};


// ==========================================
// Main Anomalies Component
// ==========================================

export default function Anomalies() {

    const [searchParams, setSearchParams] = useSearchParams();

    const requestedWebsiteId =
        searchParams.get("websiteId") || "";


    // Website state

    const [websites, setWebsites] = useState([]);
    const [websiteId, setWebsiteId] = useState("");


    // Detection configuration

    const [detectionType, setDetectionType] = useState("hourly");
    const [sensitivity, setSensitivity] = useState(0.05);
    const [demo, setDemo] = useState(false);


    // Anomaly state

    const [result, setResult] = useState(null);
    const [savedAnomalies, setSavedAnomalies] = useState([]);
    const [anomalySummary, setAnomalySummary] = useState(null);


    // Phase 8 monitoring state

    const [alertSettings, setAlertSettings] = useState(null);
    const [schedulerStatus, setSchedulerStatus] = useState(null);
    const [unreadAlerts, setUnreadAlerts] = useState(null);


    // UI state

    const [websiteLoading, setWebsiteLoading] = useState(true);
    const [dataLoading, setDataLoading] = useState(false);
    const [detecting, setDetecting] = useState(false);
    const [resolvingId, setResolvingId] = useState(null);

    const [statusFilter, setStatusFilter] = useState("all");
    const [severityFilter, setSeverityFilter] = useState("all");

    const [error, setError] = useState("");
    const [warning, setWarning] = useState("");
    const [success, setSuccess] = useState("");


    // ======================================
    // Load Verified Websites
    // ======================================

    useEffect(() => {

        const controller = new AbortController();

        async function loadWebsites() {

            setWebsiteLoading(true);

            try {

                const response = await api.get("/websites", {
                    signal: controller.signal
                });

                if (controller.signal.aborted) return;

                const data = response.data;

                const websiteList = Array.isArray(data)
                    ? data
                    : data.websites;

                if (!Array.isArray(websiteList)) {
                    throw new Error("Invalid website response.");
                }

                const verified = websiteList.filter(
                    website => website.isVerified === true
                );

                setWebsites(verified);

                const requestedExists = verified.some(
                    website => website._id === requestedWebsiteId
                );

                const selectedId = requestedExists
                    ? requestedWebsiteId
                    : verified[0]?._id || "";

                setWebsiteId(selectedId);

            } catch (err) {

                if (controller.signal.aborted) return;

                console.error("Website loading failed:", err);

                setError(
                    err.response?.data?.message ||
                    "Unable to load verified websites."
                );

            } finally {

                if (!controller.signal.aborted) {
                    setWebsiteLoading(false);
                }
            }
        }

        loadWebsites();

        return () => controller.abort();

    }, [requestedWebsiteId]);


    // ======================================
    // Load Anomaly and Monitoring Information
    // ======================================

    const loadWebsiteData = useCallback(
        async (id, signal) => {

            if (!id) return;

            setDataLoading(true);
            setWarning("");

            try {

                const responses = await Promise.allSettled([

                    // Saved anomalies
                    api.get(`/anomalies/${id}`, {
                        signal
                    }),

                    // Anomaly summary
                    api.get(`/anomalies/${id}/summary`, {
                        signal
                    }),

                    // Website-specific alert settings
                    api.get(`/alerts/settings/${id}`, {
                        signal
                    }),

                    // Scheduler status
                    api.get("/alerts/scheduler/status", {
                        signal
                    }),

                    // Website-specific unread alert count
                    api.get("/alerts", {
                        params: {
                            websiteId: id,
                            unreadOnly: true,
                            page: 1,
                            limit: 1
                        },
                        signal
                    })

                ]);

                if (signal?.aborted) return;

                const [
                    anomalyResponse,
                    summaryResponse,
                    settingsResponse,
                    schedulerResponse,
                    alertsResponse
                ] = responses;

                const failedSections = [];


                // Saved Anomalies

                if (anomalyResponse.status === "fulfilled") {

                    const data = anomalyResponse.value.data;

                    const records = Array.isArray(data)
                        ? data
                        : data.records || data.anomalies;

                    if (Array.isArray(records)) {

                        setSavedAnomalies(records);

                    } else {

                        setSavedAnomalies([]);
                        failedSections.push("saved anomalies");
                    }

                } else {

                    setSavedAnomalies([]);
                    failedSections.push("saved anomalies");
                }


                // Anomaly Summary

                if (summaryResponse.status === "fulfilled") {

                    setAnomalySummary(
                        summaryResponse.value.data.summary ||
                        summaryResponse.value.data
                    );

                } else {

                    setAnomalySummary(null);
                    failedSections.push("anomaly summary");
                }


                // Alert Settings

                if (settingsResponse.status === "fulfilled") {

                    setAlertSettings(
                        settingsResponse.value.data.settings ||
                        settingsResponse.value.data
                    );

                } else {

                    setAlertSettings(null);
                    failedSections.push("alert settings");
                }


                // Scheduler Status

                if (schedulerResponse.status === "fulfilled") {

                    setSchedulerStatus(
                        schedulerResponse.value.data
                    );

                } else {

                    setSchedulerStatus(null);
                    failedSections.push("scheduler status");
                }


                // Unread Alerts

                if (alertsResponse.status === "fulfilled") {

                    const total =
                        alertsResponse.value.data.total;

                    setUnreadAlerts(
                        total != null &&
                        Number.isFinite(Number(total))
                            ? Number(total)
                            : null
                    );

                } else {

                    setUnreadAlerts(null);
                    failedSections.push("unread alerts");
                }


                // Partial API Failure

                if (failedSections.length > 0) {

                    setWarning(
                        `Unable to load: ${failedSections.join(", ")}.`
                    );
                }

            } catch (err) {

                if (signal?.aborted) return;

                console.error("Website data loading failed:", err);

                setWarning(
                    "Unable to retrieve complete website information."
                );

            } finally {

                if (!signal?.aborted) {
                    setDataLoading(false);
                }
            }

        },
        []
    );


    // ======================================
    // Load Data When Website Changes
    // ======================================

    useEffect(() => {

        setResult(null);
        setSavedAnomalies([]);
        setAnomalySummary(null);
        setAlertSettings(null);
        setSchedulerStatus(null);
        setUnreadAlerts(null);
        setError("");
        setWarning("");
        setSuccess("");

        if (!websiteId) {

            setDataLoading(false);
            return;
        }

        const controller = new AbortController();

        loadWebsiteData(
            websiteId,
            controller.signal
        );

        return () => controller.abort();

    }, [websiteId, loadWebsiteData]);


    // ======================================
    // Website Selection
    // ======================================

    function handleWebsiteChange(event) {

        const id = event.target.value;

        setWebsiteId(id);

        setSearchParams(
            { websiteId: id },
            { replace: true }
        );

        setResult(null);
        setError("");
        setSuccess("");
    }


    // ======================================
    // Reset Detection Result
    // ======================================

    function resetResult() {

        setResult(null);
        setError("");
        setSuccess("");
    }


    // ======================================
    // Manual Anomaly Detection
    // ======================================

    async function detectAnomalies() {

        if (!websiteId) {

            setError("Please select a verified website.");
            return;
        }

        if (detecting || dataLoading || resolvingId) return;

        setDetecting(true);
        setResult(null);
        setError("");
        setSuccess("");

        try {

            const response = await api.post(
                `/anomalies/${websiteId}/detect`,
                {
                    type: detectionType,
                    demo: demo,
                    contamination: Number(sensitivity)
                }
            );

            const data = response.data;

            if (
                data.success === false ||
                !Array.isArray(data.records)
            ) {

                throw new Error(
                    data.message ||
                    "Invalid anomaly detection response."
                );
            }

            setResult(data);

            if (demo) {

                setSuccess(
                    "Demo anomaly detection completed. " +
                    "Synthetic results are not saved and do not generate alerts."
                );

            } else {

                setSuccess(
                    "Anomaly detection completed successfully. " +
                    "Detected anomalies have been saved."
                );

                await loadWebsiteData(websiteId);
            }

        } catch (err) {

            console.error("Anomaly detection failed:", err);

            setError(
                err.response?.data?.message ||
                err.message ||
                "Unable to detect anomalies."
            );

        } finally {

            setDetecting(false);
        }
    }


    // ======================================
    // Resolve Saved Anomaly
    // ======================================

    async function resolveAnomaly(anomalyId) {

        if (resolvingId || detecting || dataLoading) return;

        setResolvingId(anomalyId);
        setError("");
        setSuccess("");

        try {

            await api.patch(
                `/anomalies/${anomalyId}/resolve`
            );

            setSuccess(
                "Anomaly marked as resolved successfully."
            );

            await loadWebsiteData(websiteId);

        } catch (err) {

            console.error("Anomaly resolution failed:", err);

            setError(
                err.response?.data?.message ||
                "Unable to resolve anomaly."
            );

        } finally {

            setResolvingId(null);
        }
    }


    // ======================================
    // Manual Refresh
    // ======================================

    async function refreshData() {

        if (!websiteId || dataLoading || detecting || resolvingId) {
            return;
        }

        await loadWebsiteData(websiteId);
    }


    // ======================================
    // Date Formatting
    // ======================================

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

        }) + " IST";
    }


    // ======================================
    // Format Period in UTC
    // ======================================

    function formatPeriod(value, type) {

        if (!value) return "--";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "--";
        }

        const iso = date.toISOString();

        if (type === "monthly") {
            return iso.slice(0, 7);
        }

        if (type === "daily") {
            return iso.slice(0, 10);
        }

        return iso.slice(0, 16).replace("T", " ");
    }


    // ======================================
    // Format Anomaly Type
    // ======================================

    function formatAnomalyType(type) {

        if (type === "traffic_spike") {
            return "Traffic Spike";
        }

        if (type === "traffic_drop") {
            return "Traffic Drop";
        }

        return "--";
    }


    // ======================================
    // Severity Badge
    // ======================================

    function severityBadge(severity) {

        if (severity === "high") {
            return "bg-danger";
        }

        if (severity === "medium") {
            return "bg-warning text-dark";
        }

        if (severity === "low") {
            return "bg-info text-dark";
        }

        return "bg-secondary";
    }


    // ======================================
    // Calculate Percentage Change
    // ======================================

    function percentageChange(actual, expected) {

        if (
            expected == null ||
            actual == null ||
            Number(expected) <= 0
        ) {
            return "--";
        }

        const percentage =
            ((Number(actual) - Number(expected)) /
                Number(expected)) * 100;

        if (!Number.isFinite(percentage)) {
            return "--";
        }

        return `${percentage > 0 ? "+" : ""}${percentage.toFixed(2)}%`;
    }


    // ======================================
    // Derived Information
    // ======================================

    const selectedWebsite = websites.find(
        website => website._id === websiteId
    );

    const monitoringEnabled =
        alertSettings?.monitoringEnabled === true;

    const schedulerRunning =
        schedulerStatus?.running === true;

    const busy =
        detecting || dataLoading || resolvingId !== null;

    const detectedAnomalies =
        result?.records?.filter(
            record => record.isAnomaly === true
        ) || [];

    const filteredAnomalies = savedAnomalies.filter(anomaly => {

        const matchesStatus =
            statusFilter === "all" ||
            anomaly.status === statusFilter;

        const matchesSeverity =
            severityFilter === "all" ||
            anomaly.severity === severityFilter;

        return matchesStatus && matchesSeverity;
    });


    // ======================================
    // Chart Data
    // ======================================

    const chartData = result ? {

        labels: result.records.map(record =>
            formatPeriod(
                record.periodStart,
                result.detectionType || detectionType
            )
        ),

        datasets: [

            {
                label: "Actual Traffic",
                data: result.records.map(
                    record => record.pageViews
                ),
                borderColor: "#6366f1",
                backgroundColor: "#6366f1",
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 2
            },

            {
                label: "Expected Traffic",
                data: result.records.map(
                    record => record.expectedTraffic
                ),
                borderColor: "#16a34a",
                backgroundColor: "#16a34a",
                borderDash: [6, 5],
                borderWidth: 2,
                tension: 0.3,
                pointRadius: 0
            },

            {
                label: "Detected Anomalies",
                data: result.records.map(
                    record => record.isAnomaly
                        ? record.pageViews
                        : null
                ),
                borderColor: "#dc2626",
                backgroundColor: "#dc2626",
                pointRadius: 6,
                pointHoverRadius: 9,
                showLine: false
            }

        ]

    } : null;


    // ======================================
    // Chart Options
    // ======================================

    const chartOptions = {

        responsive: true,

        maintainAspectRatio: false,

        interaction: {
            mode: "index",
            intersect: false
        },

        plugins: {

            legend: {
                position: "top"
            },

            title: {
                display: true,
                text: "Traffic Anomaly Detection"
            }

        },

        scales: {

            x: {

                title: {
                    display: true,
                    text: "Traffic Period (UTC)"
                },

                ticks: {
                    maxTicksLimit: 12
                }
            },

            y: {

                beginAtZero: true,

                title: {
                    display: true,
                    text: "Page Views"
                },

                ticks: {
                    precision: 0
                }
            }
        }
    };


    // ======================================
    // Render Page
    // ======================================

    return (

        <div className="anomaly-page container-fluid py-4">


            {/* Page Header */}

            <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-4">

                <div>

                    <Link
                        to="/dashboard"
                        className="text-decoration-none"
                    >
                        ← Back to Dashboard
                    </Link>

                    <h2 className="fw-bold mt-3">

                        AI Anomaly Detection

                    </h2>

                    <p className="text-muted">

                        Detect unusual website traffic patterns
                        using Isolation Forest.

                    </p>

                </div>

                <div className="d-flex flex-wrap gap-2">

                    <Link
                        to={websiteId
                            ? `/alerts?websiteId=${websiteId}`
                            : "/alerts"}
                        className="btn btn-outline-warning"
                    >

                        🔔 View Alerts

                        {unreadAlerts > 0 && (

                            <span className="badge bg-danger ms-2">

                                {unreadAlerts}

                            </span>

                        )}

                    </Link>

                    <Link
                        to={websiteId
                            ? `/alert-settings?websiteId=${websiteId}`
                            : "/alert-settings"}
                        className="btn btn-primary"
                    >

                        ⚙ Alert Settings

                    </Link>

                </div>

            </div>


            {/* Messages */}

            {error && (

                <div className="alert alert-danger">
                    {error}
                </div>

            )}

            {warning && (

                <div className="alert alert-warning">
                    {warning}
                </div>

            )}

            {success && (

                <div className="alert alert-success">
                    {success}
                </div>

            )}


            {/* Website Loading */}

            {websiteLoading && (

                <div className="anomaly-card p-5 text-center">

                    <div className="spinner-border text-primary" />

                    <p className="mt-3">

                        Loading verified websites...

                    </p>

                </div>

            )}


            {/* No Verified Websites */}

            {!websiteLoading && websites.length === 0 && (

                <div className="anomaly-card p-5 text-center">

                    <h4>No Verified Websites</h4>

                    <p className="text-muted">

                        Register and verify a website before
                        performing anomaly detection.

                    </p>

                    <Link
                        to="/websites"
                        className="btn btn-primary"
                    >

                        Manage Websites

                    </Link>

                </div>

            )}


            {!websiteLoading && websites.length > 0 && (

                <>


                    {/* Website Selection */}

                    <div className="anomaly-card p-4 mb-4">

                        <h5 className="fw-bold mb-3">

                            Select Website

                        </h5>

                        <select
                            className="form-select"
                            value={websiteId}
                            onChange={handleWebsiteChange}
                            disabled={busy}
                        >

                            {websites.map(website => (

                                <option
                                    key={website._id}
                                    value={website._id}
                                >

                                    {website.websiteName}

                                </option>

                            ))}

                        </select>

                        {selectedWebsite && (

                            <div className="d-flex justify-content-between flex-wrap gap-2 mt-3">

                                <small className="text-muted text-break">

                                    {selectedWebsite.websiteUrl}

                                </small>

                                <span className="badge bg-success">

                                    Verified

                                </span>

                            </div>

                        )}

                    </div>


                    {/* Phase 8 Automated Monitoring */}

                    <div className="anomaly-card p-4 mb-4">

                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">

                            <h5 className="fw-bold mb-0">

                                ⚡ Automated Monitoring

                            </h5>

                            <span
                                className={`badge ${
                                    !alertSettings
                                        ? "bg-secondary"
                                        : monitoringEnabled
                                            ? "bg-success"
                                            : "bg-secondary"
                                }`}
                            >

                                {!alertSettings
                                    ? "Unavailable"
                                    : monitoringEnabled
                                        ? "Enabled"
                                        : "Disabled"}

                            </span>

                        </div>


                        <div className="row g-3">

                            <div className="col-lg-3 col-md-6">

                                <div className="border rounded bg-light p-3 h-100">

                                    <small className="text-muted">

                                        Scheduler Status

                                    </small>

                                    <h5 className="mt-2 mb-0">

                                        {!schedulerStatus
                                            ? "Unknown"
                                            : schedulerRunning
                                                ? "Running"
                                                : "Stopped"}

                                    </h5>

                                </div>

                            </div>


                            <div className="col-lg-3 col-md-6">

                                <div className="border rounded bg-light p-3 h-100">

                                    <small className="text-muted">

                                        Monitoring Interval

                                    </small>

                                    <h5 className="mt-2 mb-0">

                                        {schedulerStatus?.monitoringIntervalMinutes != null

                                            ? `${schedulerStatus.monitoringIntervalMinutes} min`

                                            : "--"}

                                    </h5>

                                </div>

                            </div>


                            <div className="col-lg-3 col-md-6">

                                <div className="border rounded bg-light p-3 h-100">

                                    <small className="text-muted">

                                        Detection Type

                                    </small>

                                    <h5 className="mt-2 mb-0 text-capitalize">

                                        {alertSettings?.detectionType || "--"}

                                    </h5>

                                </div>

                            </div>


                            <div className="col-lg-3 col-md-6">

                                <div className="border rounded bg-light p-3 h-100">

                                    <small className="text-muted">

                                        Unread Alerts

                                    </small>

                                    <h5 className="mt-2 mb-0 text-danger">

                                        {unreadAlerts ?? "--"}

                                    </h5>

                                </div>

                            </div>

                        </div>


                        {/* Monitoring Preferences */}

                        {alertSettings && (

                            <div className="row g-3 mt-2">

                                <div className="col-md-4">

                                    <small className="text-muted">

                                        Minimum Alert Severity

                                    </small>

                                    <p className="fw-semibold text-capitalize">

                                        {alertSettings.minimumSeverity || "--"}

                                    </p>

                                </div>


                                <div className="col-md-4">

                                    <small className="text-muted">

                                        In-App Notifications

                                    </small>

                                    <p className="fw-semibold">

                                        {alertSettings.inAppEnabled
                                            ? "Enabled"
                                            : "Disabled"}

                                    </p>

                                </div>


                                <div className="col-md-4">

                                    <small className="text-muted">

                                        Email Notifications Preference

                                    </small>

                                    <p className="fw-semibold">

                                        {alertSettings.emailEnabled
                                            ? "Enabled"
                                            : "Disabled"}

                                    </p>

                                </div>

                            </div>

                        )}


                        {/* Monitoring Status Messages */}

                        {alertSettings && !monitoringEnabled && (

                            <div className="alert alert-info mt-3">

                                Automated monitoring is disabled for
                                this website. Enable it in Alert Settings
                                to receive automatic anomaly alerts.

                            </div>

                        )}

                        {monitoringEnabled &&
                            schedulerStatus &&
                            !schedulerRunning && (

                            <div className="alert alert-warning mt-3">

                                Monitoring is enabled, but the background
                                scheduler is currently stopped.

                            </div>

                        )}

                        {monitoringEnabled && schedulerRunning && (

                            <div className="alert alert-success mt-3">

                                Automated monitoring is enabled and the
                                scheduler is running. Detection depends
                                on sufficient completed traffic periods.

                            </div>

                        )}


                        {/* Last Monitoring Execution */}

                        <div className="border-top pt-3 mt-3">

                            <small className="text-muted">

                                Last Monitoring Check:

                                {" "}

                                {formatDate(
                                    alertSettings?.lastCheckedAt
                                )}

                            </small>

                            <p className="text-muted small mt-2 mb-0">

                                Status:{" "}

                                {alertSettings?.lastMonitoringStatus
                                    ?.replaceAll("_", " ") || "Not available"}

                            </p>

                            {alertSettings?.lastMonitoringMessage && (

                                <p className="text-muted small mt-2">

                                    {alertSettings.lastMonitoringMessage}

                                </p>

                            )}

                        </div>


                        <div className="d-flex flex-wrap gap-2 mt-3">

                            <Link
                                to={`/alert-settings?websiteId=${websiteId}`}
                                className="btn btn-primary"
                            >

                                Configure Monitoring

                            </Link>

                            <Link
                                to={`/alerts?websiteId=${websiteId}`}
                                className="btn btn-outline-primary"
                            >

                                View Notifications

                            </Link>

                            <button
                                className="btn btn-outline-secondary"
                                onClick={refreshData}
                                disabled={busy}
                            >

                                {dataLoading
                                    ? "Refreshing..."
                                    : "Refresh Status"}

                            </button>

                        </div>

                    </div>


                    {/* Manual Anomaly Detection */}

                    <div className="anomaly-card p-4 mb-4">

                        <h5 className="fw-bold mb-3">

                            Manual Anomaly Detection

                        </h5>

                        <p className="text-muted">

                            Analyze historical website traffic manually
                            using your selected detection configuration.

                        </p>

                        <div className="anomaly-filters row g-3">

                            <div className="col-md-4">

                                <label className="form-label fw-semibold">

                                    Detection Type

                                </label>

                                <select
                                    className="form-select"
                                    value={detectionType}
                                    disabled={busy}
                                    onChange={event => {

                                        setDetectionType(
                                            event.target.value
                                        );

                                        resetResult();
                                    }}
                                >

                                    <option value="hourly">
                                        Hourly
                                    </option>

                                    <option value="daily">
                                        Daily
                                    </option>

                                    <option value="monthly">
                                        Monthly
                                    </option>

                                </select>

                            </div>


                            <div className="col-md-4">

                                <label className="form-label fw-semibold">

                                    Anomaly Sensitivity

                                </label>

                                <select
                                    className="form-select"
                                    value={sensitivity}
                                    disabled={busy}
                                    onChange={event => {

                                        setSensitivity(
                                            Number(event.target.value)
                                        );

                                        resetResult();
                                    }}
                                >

                                    <option value={0.01}>
                                        Very Low (1%)
                                    </option>

                                    <option value={0.03}>
                                        Low (3%)
                                    </option>

                                    <option value={0.05}>
                                        Normal (5%)
                                    </option>

                                    <option value={0.10}>
                                        High (10%)
                                    </option>

                                    <option value={0.15}>
                                        Very High (15%)
                                    </option>

                                </select>

                            </div>


                            <div className="col-md-4">

                                <label className="form-label fw-semibold">

                                    Detection Algorithm

                                </label>

                                <input
                                    className="form-control"
                                    value="Isolation Forest"
                                    readOnly
                                />

                            </div>

                        </div>


                        {/* Historical Data Requirement */}

                        <div className="alert alert-info mt-4">

                            <strong>

                                Minimum Historical Data:

                            </strong>

                            {" "}

                            {CONFIG[detectionType].minimum}

                            <br />

                            <small>

                                Detection uses completed traffic
                                periods in UTC.

                            </small>

                        </div>


                        {/* Demo Mode */}

                        <div className="form-check mt-3">

                            <input
                                type="checkbox"
                                className="form-check-input"
                                id="demoMode"
                                checked={demo}
                                disabled={busy}
                                onChange={event => {

                                    setDemo(event.target.checked);

                                    resetResult();
                                }}
                            />

                            <label
                                className="form-check-label"
                                htmlFor="demoMode"
                            >

                                Enable Demo Mode
                                (Synthetic Traffic Data)

                            </label>

                        </div>

                        {demo && (

                            <div className="alert alert-warning mt-3">

                                Demo mode uses artificial traffic data.
                                Results will not be stored in MongoDB
                                and will not generate real notifications.

                            </div>

                        )}


                        {/* Manual Detection Information */}

                        <small className="text-muted d-block mt-3">

                            Manual detection does not change your
                            automated monitoring settings or directly
                            send notifications.

                        </small>


                        <button
                            className="btn btn-primary mt-3"
                            onClick={detectAnomalies}
                            disabled={busy || !websiteId}
                        >

                            {detecting

                                ? "Detecting Anomalies..."

                                : "Detect Anomalies"}

                        </button>

                    </div>


                    {/* Detection Loading */}

                    {detecting && (

                        <div className="anomaly-card p-5 text-center mb-4">

                            <div className="spinner-border text-primary" />

                            <h5 className="mt-3">

                                Analyzing Traffic Data

                            </h5>

                            <p className="text-muted">

                                Isolation Forest is identifying
                                unusual traffic patterns.

                            </p>

                        </div>

                    )}


                    {/* Detection Results */}

                    {result && (

                        <>


                            {/* Demo Warning */}

                            {result.dataSource === "synthetic" && (

                                <div className="alert alert-warning">

                                    These results are based on
                                    synthetic demonstration data.

                                </div>

                            )}


                            {/* Result Statistics */}

                            <div className="row g-3 mb-4">

                                {[
                                    {
                                        title: "Analyzed Periods",
                                        value: result.totalPeriods,
                                        color: "text-primary"
                                    },
                                    {
                                        title: "Normal Periods",
                                        value: result.normalPeriods,
                                        color: "text-success"
                                    },
                                    {
                                        title: "Detected Anomalies",
                                        value: result.anomalyCount,
                                        color: "text-danger"
                                    },
                                    {
                                        title: "Anomaly Rate",
                                        value: `${result.anomalyRate}%`,
                                        color: "text-warning"
                                    }
                                ].map(item => (

                                    <div
                                        className="col-lg-3 col-md-6"
                                        key={item.title}
                                    >

                                        <div className="anomaly-card p-3 h-100">

                                            <small className="text-muted">

                                                {item.title}

                                            </small>

                                            <h2 className={`fw-bold mt-2 ${item.color}`}>

                                                {item.value ?? "--"}

                                            </h2>

                                        </div>

                                    </div>

                                ))}

                            </div>


                            {/* Anomaly Detection Chart */}

                            <div className="anomaly-card p-4 mb-4">

                                <h5 className="fw-bold mb-3">

                                    Traffic Anomaly Visualization

                                </h5>

                                <div
                                    className="anomaly-chart"
                                    style={{
                                        height: "400px",
                                        position: "relative"
                                    }}
                                >

                                    <Line
                                        data={chartData}
                                        options={chartOptions}
                                    />

                                </div>

                            </div>


                            {/* Detected Anomaly Table */}

                            <div className="anomaly-card p-4 mb-4">

                                <h5 className="fw-bold mb-3">

                                    Detected Anomalies

                                </h5>

                                {detectedAnomalies.length === 0 ? (

                                    <div className="alert alert-success">

                                        No anomalies detected in the
                                        analyzed traffic periods.

                                    </div>

                                ) : (

                                    <div className="table-responsive">

                                        <table className="table table-hover align-middle">

                                            <thead className="table-light">

                                                <tr>

                                                    <th>Period (UTC)</th>
                                                    <th>Actual Views</th>
                                                    <th>Expected Views</th>
                                                    <th>Change</th>
                                                    <th>Anomaly Type</th>
                                                    <th>Severity</th>
                                                    <th>Score</th>

                                                </tr>

                                            </thead>

                                            <tbody>

                                                {detectedAnomalies.map(record => (

                                                    <tr key={record.periodStart}>

                                                        <td>

                                                            {formatPeriod(
                                                                record.periodStart,
                                                                result.detectionType
                                                            )}

                                                        </td>

                                                        <td>

                                                            {record.pageViews}

                                                        </td>

                                                        <td>

                                                            {record.expectedTraffic}

                                                        </td>

                                                        <td className="fw-semibold">

                                                            {percentageChange(
                                                                record.pageViews,
                                                                record.expectedTraffic
                                                            )}

                                                        </td>

                                                        <td>

                                                            {formatAnomalyType(
                                                                record.anomalyType
                                                            )}

                                                        </td>

                                                        <td>

                                                            <span className={`badge ${severityBadge(record.severity)}`}>

                                                                {record.severity}

                                                            </span>

                                                        </td>

                                                        <td>

                                                            {Number.isFinite(record.anomalyScore)
                                                                ? record.anomalyScore.toFixed(4)
                                                                : "--"}

                                                        </td>

                                                    </tr>

                                                ))}

                                            </tbody>

                                        </table>

                                    </div>

                                )}

                            </div>

                        </>

                    )}


                    {/* Saved Anomaly Summary */}

                    <h4 className="fw-bold mb-3">

                        Saved Anomaly Overview

                    </h4>

                    <div className="row g-3 mb-4">

                        {[
                            {
                                title: "Total Saved Anomalies",
                                value: anomalySummary?.total,
                                color: "text-primary"
                            },
                            {
                                title: "Unresolved Anomalies",
                                value: anomalySummary?.unresolved,
                                color: "text-danger"
                            },
                            {
                                title: "Resolved Anomalies",
                                value: anomalySummary?.resolved,
                                color: "text-success"
                            }
                        ].map(item => (

                            <div
                                className="col-md-4"
                                key={item.title}
                            >

                                <div className="anomaly-card p-3 h-100">

                                    <small className="text-muted">

                                        {item.title}

                                    </small>

                                    <h2 className={`fw-bold mt-2 ${item.color}`}>

                                        {item.value ?? "--"}

                                    </h2>

                                </div>

                            </div>

                        ))}

                    </div>


                    {/* Saved Anomalies */}

                    <div className="anomaly-card p-4 mb-4">

                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-3 mb-3">

                            <h5 className="fw-bold mb-0">

                                Saved Anomaly History

                            </h5>

                            <button
                                className="btn btn-outline-primary btn-sm"
                                onClick={refreshData}
                                disabled={busy}
                            >

                                Refresh History

                            </button>

                        </div>


                        {/* Filters */}

                        <div className="row g-3 mb-4">

                            <div className="col-md-6">

                                <label className="form-label">

                                    Filter by Status

                                </label>

                                <select
                                    className="form-select"
                                    value={statusFilter}
                                    onChange={event =>
                                        setStatusFilter(event.target.value)
                                    }
                                >

                                    <option value="all">
                                        All Statuses
                                    </option>

                                    <option value="unresolved">
                                        Unresolved
                                    </option>

                                    <option value="resolved">
                                        Resolved
                                    </option>

                                </select>

                            </div>


                            <div className="col-md-6">

                                <label className="form-label">

                                    Filter by Severity

                                </label>

                                <select
                                    className="form-select"
                                    value={severityFilter}
                                    onChange={event =>
                                        setSeverityFilter(event.target.value)
                                    }
                                >

                                    <option value="all">
                                        All Severities
                                    </option>

                                    <option value="high">
                                        High
                                    </option>

                                    <option value="medium">
                                        Medium
                                    </option>

                                    <option value="low">
                                        Low
                                    </option>

                                </select>

                            </div>

                        </div>


                        {/* Saved Anomaly Table */}

                        {dataLoading ? (

                            <p className="text-muted">

                                Loading anomaly history...

                            </p>

                        ) : filteredAnomalies.length === 0 ? (

                            <p className="text-muted">

                                No saved anomalies match the selected filters.

                            </p>

                        ) : (

                            <div className="table-responsive">

                                <table className="table table-hover align-middle">

                                    <thead className="table-light">

                                        <tr>

                                            <th>Period (UTC)</th>
                                            <th>Detection</th>
                                            <th>Source</th>
                                            <th>Actual</th>
                                            <th>Expected</th>
                                            <th>Type</th>
                                            <th>Severity</th>
                                            <th>Status</th>
                                            <th>Action</th>

                                        </tr>

                                    </thead>

                                    <tbody>

                                        {filteredAnomalies.map(anomaly => (

                                            <tr key={anomaly._id}>

                                                <td>

                                                    {formatPeriod(
                                                        anomaly.periodStart,
                                                        anomaly.detectionType
                                                    )}

                                                </td>

                                                <td className="text-capitalize">

                                                    {anomaly.detectionType}

                                                </td>

                                                <td>

                                                    {anomaly.source === "automated"

                                                        ? (

                                                            <span className="badge bg-primary">

                                                                Automated

                                                            </span>

                                                        ) : (

                                                            <span className="badge bg-secondary">

                                                                {anomaly.source === "manual"
                                                                    ? "Manual"
                                                                    : "Not recorded"}

                                                            </span>

                                                        )}

                                                </td>

                                                <td>

                                                    {anomaly.pageViews}

                                                </td>

                                                <td>

                                                    {anomaly.expectedTraffic}

                                                </td>

                                                <td>

                                                    {formatAnomalyType(
                                                        anomaly.anomalyType
                                                    )}

                                                </td>

                                                <td>

                                                    <span className={`badge ${severityBadge(anomaly.severity)}`}>

                                                        {anomaly.severity}

                                                    </span>

                                                </td>

                                                <td>

                                                    <span className={`badge ${
                                                        anomaly.status === "resolved"
                                                            ? "bg-success"
                                                            : "bg-danger"
                                                    }`}>

                                                        {anomaly.status}

                                                    </span>

                                                </td>

                                                <td>

                                                    {anomaly.status === "unresolved" ? (

                                                        <button
                                                            className="btn btn-sm btn-outline-success"
                                                            disabled={busy}
                                                            onClick={() =>
                                                                resolveAnomaly(anomaly._id)
                                                            }
                                                        >

                                                            {resolvingId === anomaly._id

                                                                ? "Resolving..."

                                                                : "Resolve"}

                                                        </button>

                                                    ) : (

                                                        <span className="text-success">

                                                            Resolved

                                                        </span>

                                                    )}

                                                </td>

                                            </tr>

                                        ))}

                                    </tbody>

                                </table>

                            </div>

                        )}

                        <small className="text-muted">

                            Showing {filteredAnomalies.length} of{" "}
                            {savedAnomalies.length} loaded anomaly records.

                            The existing backend returns up to
                            200 recent saved anomalies.

                        </small>

                    </div>


                    {/* Alerts Information */}

                    <div className="alert alert-info">

                        <h6 className="fw-bold">

                            Anomaly Resolution and Notifications

                        </h6>

                        <p className="mb-2">

                            Resolving an anomaly updates its status
                            in the anomaly history. It does not
                            automatically mark related notifications
                            as read.

                        </p>

                        <Link
                            to={`/alerts?websiteId=${websiteId}`}
                            className="alert-link"
                        >

                            Open Alerts and Notifications

                        </Link>

                    </div>

                </>

            )}

        </div>

    );
}