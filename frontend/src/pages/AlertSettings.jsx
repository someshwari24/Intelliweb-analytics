import { useState, useEffect } from "react";

import { Link, useSearchParams } from "react-router-dom";

import api from "../api";

import "./AlertSettings.css";


// ==========================================
// Default Alert Settings
// ==========================================

const DEFAULT_SETTINGS = {

    monitoringEnabled: false,

    detectionType: "hourly",

    contamination: 0.05,

    minimumSeverity: "medium",

    spikeAlerts: true,

    dropAlerts: true,

    inAppEnabled: true,

    emailEnabled: false

};


// ==========================================
// Detection Type Configuration
// ==========================================

const DETECTION_CONFIG = {

    hourly: {

        label: "Hourly Monitoring",

        minimumHistory: "72 completed hours",

        description:
            "Detect unusual traffic changes in completed hourly periods."

    },

    daily: {

        label: "Daily Monitoring",

        minimumHistory: "14 completed days",

        description:
            "Detect unusual changes in daily website traffic."

    },

    monthly: {

        label: "Monthly Monitoring",

        minimumHistory: "12 completed months",

        description:
            "Detect long-term monthly traffic anomalies."

    }

};


// ==========================================
// Format Date in IST
// ==========================================

function formatDate(value) {

    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {

        return "Not available";

    }

    return date.toLocaleString("en-IN", {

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
// Extract Editable Settings
// ==========================================

function extractSettings(data = {}) {

    const settings = {};

    Object.keys(DEFAULT_SETTINGS).forEach(key => {

        settings[key] = data[key] ?? DEFAULT_SETTINGS[key];

    });

    return settings;

}


// ==========================================
// Format Monitoring Status
// ==========================================

function formatMonitoringStatus(status) {

    const statuses = {

        success: "Completed Successfully",

        skipped: "No New Period / Skipped",

        waiting_for_data: "Waiting for Historical Data",

        error: "Monitoring Failed",

        pending: "Waiting for Next Execution",

        disabled: "Monitoring Disabled"

    };

    return statuses[status] || "Not Started";

}


// ==========================================
// Reusable Toggle Component
// ==========================================

function SettingToggle({

    id,

    title,

    description,

    checked,

    onChange,

    disabled = false

}) {

    return (

        <div className="setting-toggle-row">

            <div className="setting-toggle-info">

                <label htmlFor={id}>

                    {title}

                </label>

                <p>{description}</p>

            </div>

            <div className="form-check form-switch">

                <input

                    id={id}

                    type="checkbox"

                    role="switch"

                    className="form-check-input"

                    checked={checked}

                    disabled={disabled}

                    onChange={event =>

                        onChange(event.target.checked)

                    }

                />

            </div>

        </div>

    );

}


// ==========================================
// Main Alert Settings Component
// ==========================================

export default function AlertSettings() {

    const [searchParams, setSearchParams] =
        useSearchParams();

    const requestedWebsiteId =
        searchParams.get("websiteId") || "";


    // Website state

    const [websites, setWebsites] = useState([]);

    const [websiteId, setWebsiteId] = useState("");

    const [websiteLoading, setWebsiteLoading] =
        useState(true);


    // Settings state

    const [settings, setSettings] = useState({

        ...DEFAULT_SETTINGS

    });

    const [savedSettings, setSavedSettings] =
        useState(null);

    const [monitoringInfo, setMonitoringInfo] =
        useState(null);


    // Scheduler and email state

    const [schedulerStatus, setSchedulerStatus] =
        useState(null);

    const [emailConfigured, setEmailConfigured] =
        useState(false);


    // UI state

    const [loading, setLoading] = useState(false);

    const [saving, setSaving] = useState(false);

    const [error, setError] = useState("");

    const [success, setSuccess] = useState("");

    const [warning, setWarning] = useState("");

    const [refreshKey, setRefreshKey] = useState(0);


    // ======================================
    // Derived Values
    // ======================================

    const selectedWebsite = websites.find(

        website => website._id === websiteId

    );


    const detectionConfig =

        DETECTION_CONFIG[settings.detectionType]

        || DETECTION_CONFIG.hourly;


    const hasChanges =

        savedSettings !== null &&

        JSON.stringify(settings) !==

        JSON.stringify(savedSettings);


    const formDisabled =

        websiteLoading ||

        loading ||

        saving ||

        !websiteId ||

        savedSettings === null;


    // ======================================
    // Load Verified Websites
    // ======================================

    useEffect(() => {

        const controller = new AbortController();


        async function loadWebsites() {

            setWebsiteLoading(true);

            setError("");


            try {

                const response = await api.get(

                    "/websites",

                    {

                        signal: controller.signal

                    }

                );


                if (controller.signal.aborted) return;


                const data = response.data;


                const websiteList = Array.isArray(data)

                    ? data

                    : data.websites;


                if (!Array.isArray(websiteList)) {

                    throw new Error(

                        "Invalid website response."

                    );

                }


                const verifiedWebsites =

                    websiteList.filter(

                        website => website.isVerified === true

                    );


                setWebsites(verifiedWebsites);


                const requestedWebsite =

                    verifiedWebsites.find(

                        website =>

                            website._id === requestedWebsiteId

                    );


                if (requestedWebsite) {

                    setWebsiteId(requestedWebsite._id);

                } else if (verifiedWebsites.length > 0) {

                    setWebsiteId(

                        verifiedWebsites[0]._id

                    );

                } else {

                    setWebsiteId("");

                }

            } catch (err) {

                if (controller.signal.aborted) return;


                console.error(err);


                setError(

                    err.response?.data?.message ||

                    err.message ||

                    "Unable to retrieve websites."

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
    // Load Website Alert Settings
    // ======================================

    useEffect(() => {

        if (!websiteId) {

            setSavedSettings(null);

            setMonitoringInfo(null);

            return;

        }


        const controller = new AbortController();


        async function loadSettings() {

            setLoading(true);

            setSavedSettings(null);

            setMonitoringInfo(null);

            setError("");

            setSuccess("");

            setWarning("");


            try {

                const [

                    settingsResponse,

                    schedulerResponse

                ] = await Promise.all([

                    api.get(

                        `/alerts/settings/${websiteId}`,

                        {

                            signal: controller.signal

                        }

                    ),

                    api.get(

                        "/alerts/scheduler/status",

                        {

                            signal: controller.signal

                        }

                    ).catch(() => null)

                ]);


                if (controller.signal.aborted) return;


                const data = settingsResponse.data;


                if (!data.settings) {

                    throw new Error(

                        "Invalid alert settings response."

                    );

                }


                const editableSettings =

                    extractSettings(data.settings);


                setSettings(editableSettings);

                setSavedSettings({

                    ...editableSettings

                });

                setMonitoringInfo(data.settings);

                setEmailConfigured(

                    Boolean(data.emailConfigured)

                );

                setSchedulerStatus(

                    schedulerResponse?.data || null

                );

            } catch (err) {

                if (controller.signal.aborted) return;


                console.error(err);


                setError(

                    err.response?.data?.message ||

                    err.message ||

                    "Unable to retrieve alert settings."

                );

            } finally {

                if (!controller.signal.aborted) {

                    setLoading(false);

                }

            }

        }


        loadSettings();


        return () => controller.abort();

    }, [websiteId, refreshKey]);


    // ======================================
    // Change Selected Website
    // ======================================

    function handleWebsiteChange(event) {

        const newWebsiteId = event.target.value;


        if (hasChanges) {

            const confirmed = window.confirm(

                "You have unsaved changes. " +

                "Do you want to discard them?"

            );


            if (!confirmed) return;

        }


        setSavedSettings(null);

        setMonitoringInfo(null);

        setWebsiteId(newWebsiteId);

        setSuccess("");

        setError("");

        setWarning("");


        setSearchParams(

            {

                websiteId: newWebsiteId

            },

            {

                replace: true

            }

        );

    }


    // ======================================
    // Update Individual Setting
    // ======================================

    function updateSetting(field, value) {

        setSettings(previous => ({

            ...previous,

            [field]: value

        }));


        setSuccess("");

        setError("");

        setWarning("");

    }


    // ======================================
    // Validate Alert Settings
    // ======================================

    function validateSettings() {

        if (!websiteId) {

            return "Please select a website.";

        }


        if (!selectedWebsite?.isVerified) {

            return "Please verify your website first.";

        }


        if (

            !["hourly", "daily", "monthly"]

                .includes(settings.detectionType)

        ) {

            return "Invalid detection type.";

        }


        if (

            !Number.isFinite(settings.contamination) ||

            settings.contamination < 0.01 ||

            settings.contamination > 0.15

        ) {

            return "Sensitivity must be between 1% and 15%.";

        }


        if (

            !["low", "medium", "high"]

                .includes(settings.minimumSeverity)

        ) {

            return "Invalid minimum severity.";

        }


        if (settings.monitoringEnabled) {


            if (

                !settings.spikeAlerts &&

                !settings.dropAlerts

            ) {

                return (

                    "Enable at least one anomaly alert type."

                );

            }


            if (

                !settings.inAppEnabled &&

                !settings.emailEnabled

            ) {

                return (

                    "Enable at least one notification channel."

                );

            }

        }


        return null;

    }


    // ======================================
    // Save Alert Settings
    // ======================================

    async function saveSettings(event) {

        event.preventDefault();


        if (formDisabled || !hasChanges) return;


        setError("");

        setSuccess("");

        setWarning("");


        const validationError = validateSettings();


        if (validationError) {

            setError(validationError);

            return;

        }


        setSaving(true);


        try {

            // Send only editable fields to backend

            const payload = extractSettings(settings);


            const response = await api.put(

                `/alerts/settings/${websiteId}`,

                payload

            );


            const data = response.data;


            if (!data.success || !data.settings) {

                throw new Error(

                    data.message ||

                    "Unable to save settings."

                );

            }


            const updatedSettings =

                extractSettings(data.settings);


            setSettings(updatedSettings);

            setSavedSettings({

                ...updatedSettings

            });

            setMonitoringInfo(data.settings);

            setEmailConfigured(

                Boolean(data.emailConfigured)

            );


            setSuccess(

                data.message ||

                "Alert settings saved successfully."

            );


            if (data.warning) {

                setWarning(data.warning);

            }

        } catch (err) {

            console.error(err);


            setError(

                err.response?.data?.message ||

                err.message ||

                "Unable to save alert settings."

            );

        } finally {

            setSaving(false);

        }

    }


    // ======================================
    // Restore Default Settings
    // ======================================

    function restoreDefaults() {

        if (formDisabled) return;


        const confirmed = window.confirm(

            "Restore default alert preferences? " +

            "Changes will only be applied after saving."

        );


        if (!confirmed) return;


        setSettings({

            ...DEFAULT_SETTINGS

        });


        setError("");

        setSuccess("");

        setWarning("");

    }


    // ======================================
    // Discard Unsaved Changes
    // ======================================

    function discardChanges() {

        if (!savedSettings || saving) return;


        setSettings({

            ...savedSettings

        });


        setError("");

        setSuccess("");

        setWarning("");

    }


    // ======================================
    // Refresh Monitoring Status
    // ======================================

    function refreshStatus() {

        if (saving || loading) return;


        if (hasChanges) {

            const confirmed = window.confirm(

                "Refreshing will discard unsaved changes. " +

                "Continue?"

            );


            if (!confirmed) return;

        }


        setRefreshKey(previous => previous + 1);

    }


    // ======================================
    // Warn Before Closing or Reloading Page
    // ======================================

    useEffect(() => {

        if (!hasChanges) return;


        function handleBeforeUnload(event) {

            event.preventDefault();

            event.returnValue = "";

        }


        window.addEventListener(

            "beforeunload",

            handleBeforeUnload

        );


        return () => {

            window.removeEventListener(

                "beforeunload",

                handleBeforeUnload

            );

        };

    }, [hasChanges]);


    // ======================================
    // Render Page
    // ======================================

    return (

        <div className="alert-settings-page">


            {/* Page Header */}

            <div className="alert-settings-header">

                <div>

                    <Link

                        to="/dashboard"

                        className="settings-back-link"

                    >

                        ← Back to Dashboard

                    </Link>


                    <h1>Alert Settings</h1>


                    <p>

                        Configure automated traffic monitoring

                        and notification preferences.

                    </p>

                </div>


                <Link

                    to="/alerts"

                    className="btn btn-outline-primary"

                >

                    🔔 View Notifications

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

                </div>

            )}


            {/* Warning Message */}

            {warning && (

                <div

                    className="alert alert-warning"

                    role="alert"

                >

                    {warning}

                </div>

            )}


            {/* Website Selection */}

            <section className="settings-panel">

                <h3>🌐 Select Website</h3>


                <p className="settings-description">

                    Alert preferences are configured

                    separately for each verified website.

                </p>


                <label

                    htmlFor="settings-website"

                    className="settings-label"

                >

                    Website

                </label>


                <select

                    id="settings-website"

                    className="form-select"

                    value={websiteId}

                    onChange={handleWebsiteChange}

                    disabled={

                        websiteLoading ||

                        loading ||

                        saving ||

                        websites.length === 0

                    }

                >

                    {websiteLoading ? (

                        <option value="">

                            Loading websites...

                        </option>

                    ) : websites.length === 0 ? (

                        <option value="">

                            No verified websites

                        </option>

                    ) : (

                        websites.map(website => (

                            <option

                                key={website._id}

                                value={website._id}

                            >

                                {website.websiteName}

                            </option>

                        ))

                    )}

                </select>


                {selectedWebsite && (

                    <div className="selected-website-info">

                        <span>

                            {selectedWebsite.websiteUrl}

                        </span>


                        <span className="verified-badge">

                            ✓ Verified

                        </span>

                    </div>

                )}

            </section>


            {/* Loading State */}

            {websiteLoading || loading ? (

                <div className="settings-loading">

                    <div

                        className="spinner-border text-primary"

                        role="status"

                    >

                        <span className="visually-hidden">

                            Loading

                        </span>

                    </div>


                    <p>Loading alert settings...</p>

                </div>

            ) : websites.length === 0 ? (

                <div className="settings-empty">

                    <h3>

                        {error

                            ? "Unable to load websites"

                            : "No Verified Websites"

                        }

                    </h3>


                    <p>

                        Register and verify a website

                        before enabling automated monitoring.

                    </p>


                    <Link

                        to="/websites"

                        className="btn btn-primary"

                    >

                        Manage Websites

                    </Link>

                </div>

            ) : savedSettings === null ? (

                <div className="settings-empty">

                    <h3>Unable to load settings</h3>


                    <button

                        className="btn btn-outline-primary"

                        onClick={refreshStatus}

                    >

                        Try Again

                    </button>

                </div>

            ) : (

                <>

                    {/* Server Status */}

                    <section className="settings-panel">

                        <h3>Server Status</h3>


                        <div className="server-status-grid">

                            <div className="server-status-card">

                                <span>Background Scheduler</span>


                                <strong

                                    className={

                                        schedulerStatus?.running

                                            ? "status-active"

                                            : "status-inactive"

                                    }

                                >

                                    {schedulerStatus === null

                                        ? "Unavailable"

                                        : schedulerStatus.running

                                            ? "Running"

                                            : "Stopped"

                                    }

                                </strong>

                            </div>


                            <div className="server-status-card">

                                <span>Monitoring Interval</span>


                                <strong>

                                    {schedulerStatus

                                        ? `${schedulerStatus.monitoringIntervalMinutes} minutes`

                                        : "--"

                                    }

                                </strong>

                            </div>


                            <div className="server-status-card">

                                <span>Email Service</span>


                                <strong

                                    className={

                                        emailConfigured

                                            ? "status-active"

                                            : "status-inactive"

                                    }

                                >

                                    {emailConfigured

                                        ? "Configured"

                                        : "Not Configured"

                                    }

                                </strong>

                            </div>

                        </div>


                        {schedulerStatus &&

                            !schedulerStatus.running && (

                            <div className="settings-warning-box">

                                The background scheduler is not

                                running. Monitoring will not

                                execute until it starts.

                            </div>

                        )}

                    </section>


                    {/* Settings Form */}

                    <form onSubmit={saveSettings}>


                        {/* Automated Monitoring */}

                        <section className="settings-panel">

                            <h3>⚡ Automated Monitoring</h3>


                            <SettingToggle

                                id="monitoring-enabled"

                                title="Enable Automated Monitoring"

                                description="Automatically analyze website traffic and detect unusual traffic patterns."

                                checked={settings.monitoringEnabled}

                                disabled={formDisabled}

                                onChange={value =>

                                    updateSetting(

                                        "monitoringEnabled",

                                        value

                                    )

                                }

                            />


                            <div

                                className={

                                    `monitoring-state ${

                                        settings.monitoringEnabled

                                            ? "monitoring-on"

                                            : "monitoring-off"

                                    }`

                                }

                            >

                                {settings.monitoringEnabled

                                    ? "Automated monitoring enabled in current preferences."

                                    : "Automated monitoring disabled in current preferences."

                                }

                            </div>

                        </section>


                        {/* Detection Configuration */}

                        <section className="settings-panel">

                            <h3>🤖 Anomaly Detection Configuration</h3>


                            <p className="settings-description">

                                Configure the Isolation Forest

                                anomaly detection model.

                            </p>


                            <div className="settings-form-grid">


                                {/* Detection Type */}

                                <div className="settings-field">

                                    <label htmlFor="detection-type">

                                        Detection Type

                                    </label>


                                    <select

                                        id="detection-type"

                                        className="form-select"

                                        value={settings.detectionType}

                                        disabled={formDisabled}

                                        onChange={event =>

                                            updateSetting(

                                                "detectionType",

                                                event.target.value

                                            )

                                        }

                                    >

                                        <option value="hourly">

                                            Hourly Monitoring

                                        </option>


                                        <option value="daily">

                                            Daily Monitoring

                                        </option>


                                        <option value="monthly">

                                            Monthly Monitoring

                                        </option>

                                    </select>


                                    <small>

                                        {detectionConfig.description}

                                    </small>

                                </div>


                                {/* Sensitivity */}

                                <div className="settings-field">

                                    <label htmlFor="sensitivity">

                                        Anomaly Sensitivity

                                    </label>


                                    <select

                                        id="sensitivity"

                                        className="form-select"

                                        value={settings.contamination}

                                        disabled={formDisabled}

                                        onChange={event =>

                                            updateSetting(

                                                "contamination",

                                                Number(event.target.value)

                                            )

                                        }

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


                                        {![

                                            0.01,

                                            0.03,

                                            0.05,

                                            0.10,

                                            0.15

                                        ].includes(

                                            settings.contamination

                                        ) && (

                                            <option

                                                value={

                                                    settings.contamination

                                                }

                                            >

                                                Custom ({

                                                    settings.contamination * 100

                                                }%)

                                            </option>

                                        )}

                                    </select>


                                    <small>

                                        Higher sensitivity allows

                                        more potential outliers

                                        to be identified.

                                    </small>

                                </div>


                                {/* Minimum Severity */}

                                <div className="settings-field">

                                    <label htmlFor="minimum-severity">

                                        Minimum Alert Severity

                                    </label>


                                    <select

                                        id="minimum-severity"

                                        className="form-select"

                                        value={settings.minimumSeverity}

                                        disabled={formDisabled}

                                        onChange={event =>

                                            updateSetting(

                                                "minimumSeverity",

                                                event.target.value

                                            )

                                        }

                                    >

                                        <option value="low">

                                            Low and Above

                                        </option>


                                        <option value="medium">

                                            Medium and Above

                                        </option>


                                        <option value="high">

                                            High Only

                                        </option>

                                    </select>


                                    <small>

                                        Only anomalies meeting this

                                        severity generate alerts.

                                    </small>

                                </div>


                                {/* Algorithm */}

                                <div className="settings-field">

                                    <label htmlFor="algorithm">

                                        Detection Algorithm

                                    </label>


                                    <input

                                        id="algorithm"

                                        type="text"

                                        className="form-control"

                                        value="Isolation Forest"

                                        readOnly

                                    />


                                    <small>

                                        Unsupervised machine learning

                                        using Scikit-learn.

                                    </small>

                                </div>

                            </div>


                            {/* Historical Data Requirement */}

                            <div className="settings-info-box">

                                <strong>

                                    Minimum Historical Data Required

                                </strong>


                                <p>

                                    {detectionConfig.minimumHistory}

                                </p>


                                <small>

                                    Monitoring analyzes completed

                                    traffic periods in UTC.

                                    Insufficient historical data

                                    will delay anomaly detection.

                                </small>

                            </div>

                        </section>


                        {/* Alert Types */}

                        <section className="settings-panel">

                            <h3>📊 Anomaly Alert Types</h3>


                            <SettingToggle

                                id="spike-alerts"

                                title="Traffic Spike Alerts"

                                description="Receive notifications when website traffic increases unusually."

                                checked={settings.spikeAlerts}

                                disabled={formDisabled}

                                onChange={value =>

                                    updateSetting(

                                        "spikeAlerts",

                                        value

                                    )

                                }

                            />


                            <SettingToggle

                                id="drop-alerts"

                                title="Traffic Drop Alerts"

                                description="Receive notifications when website traffic decreases unexpectedly."

                                checked={settings.dropAlerts}

                                disabled={formDisabled}

                                onChange={value =>

                                    updateSetting(

                                        "dropAlerts",

                                        value

                                    )

                                }

                            />


                            {!settings.spikeAlerts &&

                                !settings.dropAlerts &&

                                settings.monitoringEnabled && (

                                <div className="settings-warning-box">

                                    Enable at least one anomaly

                                    alert type.

                                </div>

                            )}

                        </section>


                        {/* Notification Channels */}

                        <section className="settings-panel">

                            <h3>🔔 Notification Channels</h3>


                            <SettingToggle

                                id="in-app-enabled"

                                title="In-App Notifications"

                                description="Display traffic anomaly notifications inside IntelliWeb Analytics."

                                checked={settings.inAppEnabled}

                                disabled={formDisabled}

                                onChange={value =>

                                    updateSetting(

                                        "inAppEnabled",

                                        value

                                    )

                                }

                            />


                            <SettingToggle

                                id="email-enabled"

                                title="Email Notifications"

                                description="Send anomaly alerts to your registered account email address."

                                checked={settings.emailEnabled}

                                disabled={formDisabled}

                                onChange={value =>

                                    updateSetting(

                                        "emailEnabled",

                                        value

                                    )

                                }

                            />


                            {settings.emailEnabled &&

                                !emailConfigured && (

                                <div className="settings-warning-box">

                                    Email preferences can be saved,

                                    but the server SMTP service is

                                    not currently configured.

                                    Emails cannot be delivered until

                                    SMTP is enabled and configured.

                                </div>

                            )}


                            {settings.monitoringEnabled &&

                                !settings.inAppEnabled &&

                                !settings.emailEnabled && (

                                <div className="settings-warning-box">

                                    Enable at least one

                                    notification channel.

                                </div>

                            )}


                            <div className="settings-info-box">

                                <strong>Notification Privacy</strong>


                                <p>

                                    Email alerts are sent only to

                                    the email address associated

                                    with your registered account.

                                </p>

                            </div>

                        </section>


                        {/* Form Actions */}

                        <div className="settings-action-bar">

                            <div>

                                {hasChanges ? (

                                    <span className="unsaved-indicator">

                                        ● Unsaved changes

                                    </span>

                                ) : (

                                    <span className="saved-indicator">

                                        ✓ All changes saved

                                    </span>

                                )}

                            </div>


                            <div className="settings-action-buttons">

                                <button

                                    type="button"

                                    className="btn btn-outline-secondary"

                                    onClick={restoreDefaults}

                                    disabled={formDisabled}

                                >

                                    Restore Defaults

                                </button>


                                <button

                                    type="button"

                                    className="btn btn-outline-danger"

                                    onClick={discardChanges}

                                    disabled={

                                        !hasChanges ||

                                        formDisabled

                                    }

                                >

                                    Discard Changes

                                </button>


                                <button

                                    type="submit"

                                    className="btn btn-primary"

                                    disabled={

                                        !hasChanges ||

                                        formDisabled

                                    }

                                >

                                    {saving

                                        ? "Saving..."

                                        : "Save Settings"

                                    }

                                </button>

                            </div>

                        </div>

                    </form>


                    {/* Last Monitoring Execution */}

                    <section className="settings-panel monitoring-history-panel">

                        <div className="monitoring-history-header">

                            <h3>🕒 Last Monitoring Execution</h3>


                            <button

                                type="button"

                                className="btn btn-outline-primary btn-sm"

                                onClick={refreshStatus}

                                disabled={loading || saving}

                            >

                                ↻ Refresh Status

                            </button>

                        </div>


                        <p className="settings-description">

                            Information from the latest saved

                            automated monitoring execution.

                        </p>


                        <div className="monitoring-status-box">

                            <span>Monitoring Status</span>


                            <strong

                                className={

                                    `monitoring-status-text status-${

                                        monitoringInfo?.lastMonitoringStatus

                                        || "unknown"

                                    }`

                                }

                            >

                                {formatMonitoringStatus(

                                    monitoringInfo?.lastMonitoringStatus

                                )}

                            </strong>


                            <p>

                                {monitoringInfo?.lastMonitoringMessage

                                    || "No monitoring execution recorded yet."

                                }

                            </p>

                        </div>


                        <div className="monitoring-history-grid">

                            <div className="monitoring-history-card">

                                <span>Last Checked At</span>


                                <strong>

                                    {formatDate(

                                        monitoringInfo?.lastCheckedAt

                                    )}

                                </strong>

                            </div>


                            <div className="monitoring-history-card">

                                <span>Last Processed Period Start</span>


                                <strong>

                                    {formatDate(

                                        monitoringInfo?.lastProcessedPeriod

                                    )}

                                </strong>

                            </div>


                            <div className="monitoring-history-card">

                                <span>Anomalies Detected</span>


                                <strong>

                                    {monitoringInfo?.lastAnomalyCount

                                        ?? "--"

                                    }

                                </strong>

                            </div>


                            <div className="monitoring-history-card">

                                <span>New Alerts Generated</span>


                                <strong>

                                    {monitoringInfo?.lastAlertCount

                                        ?? "--"

                                    }

                                </strong>

                            </div>

                        </div>


                        <div className="monitoring-history-actions">

                            <Link

                                to={`/analytics?websiteId=${websiteId}`}

                                className="btn btn-outline-primary"

                            >

                                View Traffic Analytics

                            </Link>


                            <Link

                                to={`/anomalies?websiteId=${websiteId}`}

                                className="btn btn-outline-danger"

                            >

                                View Anomalies

                            </Link>


                            <Link

                                to="/alerts"

                                className="btn btn-outline-secondary"

                            >

                                View Notifications

                            </Link>

                        </div>

                    </section>

                </>

            )}

        </div>

    );

}