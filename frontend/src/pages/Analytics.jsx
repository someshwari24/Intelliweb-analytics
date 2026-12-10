import { useState, useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import api from "../api";

import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
    Filler
} from "chart.js";

import { Line, Doughnut, Bar } from "react-chartjs-2";

import "./Analytics.css";

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
    Filler
);

const COLORS = [
    "#5145CD",
    "#2563EB",
    "#10B981",
    "#F59E0B",
    "#EF4444",
    "#8B5CF6",
    "#06B6D4"
];

// Convert MongoDB UTC timestamp to IST
const formatDate = (timestamp) => {

    if (!timestamp) return "--";

    const date = new Date(timestamp);

    if (Number.isNaN(date.getTime())) return "--";

    return date.toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
    });
};

// Support aggregation arrays and count objects
const normalizeCounts = (data) => {

    if (Array.isArray(data)) {

        return data.map(item => ({
            name:
                item.name ??
                item._id ??
                item.browser ??
                item.device ??
                item.operatingSystem ??
                item.pageUrl ??
                item.page ??
                "Unknown",

            count: Number(
                item.count ??
                item.pageViews ??
                item.views ??
                item.total ??
                0
            )
        }));
    }

    if (data && typeof data === "object") {

        return Object.entries(data).map(
            ([name, count]) => ({
                name,
                count: Number(count)
            })
        );
    }

    return [];
};

const createChartData = (data) => {

    const records = normalizeCounts(data);

    return {
        labels: records.map(item => item.name),

        datasets: [
            {
                data: records.map(item => item.count),
                backgroundColor: COLORS,
                borderWidth: 1
            }
        ]
    };
};

export default function Analytics() {

    const [searchParams, setSearchParams] =
        useSearchParams();

    const websiteId =
        searchParams.get("websiteId") || "";

    const [websites, setWebsites] = useState([]);
    const [days, setDays] = useState(7);

    const [summary, setSummary] = useState(null);
    const [dailyTraffic, setDailyTraffic] = useState([]);
    const [recentTraffic, setRecentTraffic] = useState([]);

    const [websiteLoading, setWebsiteLoading] =
        useState(true);

    const [loading, setLoading] = useState(false);

    const [websiteError, setWebsiteError] = useState("");
    const [error, setError] = useState("");

    const [refreshKey, setRefreshKey] = useState(0);

    // Retrieve registered websites
    useEffect(() => {

        let active = true;

        const loadWebsites = async () => {

            try {

                setWebsiteLoading(true);
                setWebsiteError("");

                const response =
                    await api.get("/websites");

                const data = Array.isArray(response.data)
                    ? response.data
                    : response.data?.websites;

                if (!Array.isArray(data)) {

                    throw new Error(
                        "Invalid website data received"
                    );
                }

                const verified = data.filter(
                    website => website.isVerified === true
                );

                if (!active) return;

                setWebsites(verified);

                const selectedExists = verified.some(
                    website => website._id === websiteId
                );

                if (!selectedExists) {

                    setSearchParams(
                        verified.length > 0
                            ? {
                                websiteId: verified[0]._id
                            }
                            : {},
                        { replace: true }
                    );
                }

            } catch (err) {

                if (active) {

                    setWebsiteError(
                        err.response?.data?.message ||
                        err.message ||
                        "Unable to load websites"
                    );
                }

            } finally {

                if (active) {
                    setWebsiteLoading(false);
                }
            }
        };

        loadWebsites();

        return () => {
            active = false;
        };

    }, [websiteId, setSearchParams]);

    // Retrieve analytics
    useEffect(() => {

        if (!websiteId) {

            setSummary(null);
            setDailyTraffic([]);
            setRecentTraffic([]);
            return;
        }

        const controller = new AbortController();

        const loadAnalytics = async () => {

            try {

                setLoading(true);
                setError("");

                setSummary(null);
                setDailyTraffic([]);
                setRecentTraffic([]);

                const id = encodeURIComponent(websiteId);

                const config = {
                    signal: controller.signal
                };

                const [
                    summaryResponse,
                    dailyResponse,
                    recentResponse
                ] = await Promise.all([

                    api.get(
                        `/traffic/${id}/summary`,
                        config
                    ),

                    api.get(
                        `/traffic/${id}/daily?days=${days}`,
                        config
                    ),

                    api.get(
                        `/traffic/${id}?page=1&limit=10`,
                        config
                    )
                ]);

                if (controller.signal.aborted) return;

                // Summary response
                const summaryData =
                    summaryResponse.data?.summary ??
                    summaryResponse.data;

                if (
                    !summaryData ||
                    typeof summaryData !== "object" ||
                    Array.isArray(summaryData) ||
                    summaryData.totalPageViews == null
                ) {

                    throw new Error(
                        "Invalid traffic summary received"
                    );
                }

                // Daily traffic response
                const dailyData = Array.isArray(
                    dailyResponse.data
                )
                    ? dailyResponse.data
                    : (
                        dailyResponse.data?.dailyTraffic ??
                        dailyResponse.data?.daily ??
                        dailyResponse.data?.data ??
                        dailyResponse.data?.traffic
                    );

                // Recent traffic response
                const recentData = Array.isArray(
                    recentResponse.data
                )
                    ? recentResponse.data
                    : (
                        recentResponse.data?.records ??
                        recentResponse.data?.traffic ??
                        recentResponse.data?.data
                    );

                if (!Array.isArray(dailyData)) {

                    throw new Error(
                        "Invalid daily traffic data received"
                    );
                }

                if (!Array.isArray(recentData)) {

                    throw new Error(
                        "Invalid recent traffic data received"
                    );
                }

                setSummary(summaryData);
                setDailyTraffic(dailyData);
                setRecentTraffic(recentData);

            } catch (err) {

                if (controller.signal.aborted) return;

                setError(
                    err.response?.data?.message ||
                    err.message ||
                    "Unable to load analytics"
                );

            } finally {

                if (!controller.signal.aborted) {

                    setLoading(false);
                }
            }
        };

        loadAnalytics();

        return () => {
            controller.abort();
        };

    }, [websiteId, days, refreshKey]);

    // Refresh analytics
    const refreshAnalytics = () => {

        setRefreshKey(previous => previous + 1);
    };

    // Daily traffic line chart
    const dailyChart = {

        labels: dailyTraffic.map(
            item => item.date ?? item._id ?? ""
        ),

        datasets: [
            {
                label: "Page Views",

                data: dailyTraffic.map(
                    item =>
                        item.pageViews ??
                        item.count ??
                        item.views ??
                        0
                ),

                borderColor: "#5145CD",
                backgroundColor: "rgba(81,69,205,0.12)",
                tension: 0.35,
                fill: true,
                pointRadius: 4
            },

            ...(dailyTraffic.some(
                item => item.uniqueVisitors != null
            ) ? [
                {
                    label: "Unique Visitors",

                    data: dailyTraffic.map(
                        item => item.uniqueVisitors ?? 0
                    ),

                    borderColor: "#10B981",
                    backgroundColor: "#10B981",
                    tension: 0.35,
                    fill: false,
                    pointRadius: 4
                }
            ] : [])
        ]
    };

    const browserChart = createChartData(
        summary?.browsers
    );

    const deviceChart = createChartData(
        summary?.devices
    );

    const operatingSystemChart = createChartData(
        summary?.operatingSystems
    );

    const topPages = normalizeCounts(
        summary?.topPages
    );

    // Chart configuration
    const lineOptions = {

        responsive: true,
        maintainAspectRatio: false,

        plugins: {

            legend: {
                position: "top"
            }
        },

        scales: {

            y: {
                beginAtZero: true,
                ticks: {
                    precision: 0
                }
            }
        }
    };

    const doughnutOptions = {

        responsive: true,
        maintainAspectRatio: false,

        plugins: {

            legend: {
                position: "bottom"
            }
        }
    };

    const barOptions = {

        responsive: true,
        maintainAspectRatio: false,

        plugins: {

            legend: {
                display: false
            }
        },

        scales: {

            y: {
                beginAtZero: true,
                ticks: {
                    precision: 0
                }
            }
        }
    };

    const hasChartData = (chart) => {

        return chart.datasets[0].data.some(
            value => Number(value) > 0
        );
    };

    return (

        <div className="analytics-container">

            {/* Header */}

            <div className="analytics-header">

                <div>

                    <h1>Traffic Analytics</h1>

                    <p>
                        Monitor and analyze your website traffic.
                    </p>

                </div>

                <Link
                    to="/dashboard"
                    className="analytics-back"
                >
                    Back to Dashboard
                </Link>

            </div>

               {websiteId && (

    <Link
        to={`/prediction?websiteId=${websiteId}`}
        className="btn btn-success"
    >

        Predict Traffic

    </Link>

)}
         

            {websiteId && <Link to={`/anomalies?websiteId=${websiteId}`} className="btn btn-outline-danger ms-2">Detect Anomalies</Link>}
            {/* Website loading */}

            {websiteLoading && (
                <p>Loading websites...</p>
            )}

            {websiteError && (

                <div className="alert alert-danger">
                    {websiteError}
                </div>
            )}

            {/* No verified websites */}

            {!websiteLoading &&
                !websiteError &&
                websites.length === 0 && (

                <div className="analytics-card">

                    <h3>No verified websites</h3>

                    <p>
                        Register and verify a website
                        to view its analytics.
                    </p>

                    <Link
                        to="/websites"
                        className="btn btn-primary"
                    >
                        Manage Websites
                    </Link>

                </div>
            )}

            {/* Filters */}

            {websites.length > 0 && (

                <div className="analytics-filters">

                    <div className="filter-group">

                        <label>Select Website</label>

                        <select
                            value={websiteId}
                            onChange={e =>
                                setSearchParams({
                                    websiteId: e.target.value
                                })
                            }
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

                    </div>

                    <div className="filter-group">

                        <label>Traffic Chart Range</label>

                        <select
                            value={days}
                            onChange={e =>
                                setDays(Number(e.target.value))
                            }
                        >

                            <option value={7}>
                                Last 7 Days
                            </option>

                            <option value={30}>
                                Last 30 Days
                            </option>

                            <option value={90}>
                                Last 90 Days
                            </option>

                        </select>

                    </div>

                    <button
                        className="analytics-refresh"
                        onClick={refreshAnalytics}
                        disabled={loading}
                    >

                        {loading
                            ? "Loading..."
                            : "Refresh Analytics"}

                    </button>

                </div>
            )}

            {error && (

                <div className="alert alert-danger">
                    {error}
                </div>
            )}

            {loading && (

                <div className="analytics-card">
                    Loading traffic analytics...
                </div>
            )}

            {!loading &&
                !error &&
                !websiteError &&
                summary && (

                <>

                    {/* Summary Metrics */}

                    <p className="analytics-note">
                        Summary metrics show all recorded
                        traffic unless otherwise specified.
                    </p>

                    <div className="analytics-metrics">

                        <div className="analytics-metric">

                            <h6>Total Page Views</h6>

                            <h2>
                                {summary.totalPageViews ?? 0}
                            </h2>

                        </div>

                        <div className="analytics-metric">

                            <h6>Unique Visitors</h6>

                            <h2>
                                {summary.uniqueVisitors ?? 0}
                            </h2>

                        </div>

                        <div className="analytics-metric">

                            <h6>Total Sessions</h6>

                            <h2>
                                {summary.totalSessions ?? 0}
                            </h2>

                        </div>

                        <div className="analytics-metric">

                            <h6>Today's Page Views (UTC)</h6>

                            <h2>
                                {summary.todayPageViews ?? 0}
                            </h2>

                        </div>

                    </div>

                    {/* Daily Traffic */}

                    <div className="analytics-card">

                        <h3>Daily Traffic Trends</h3>

                        <p className="analytics-note">
                            Last {days} days · UTC day boundaries
                        </p>

                        <div className="large-chart">

                            {dailyTraffic.length > 0 ? (

                                <Line
                                    data={dailyChart}
                                    options={lineOptions}
                                />

                            ) : (

                                <p>No daily traffic available.</p>

                            )}

                        </div>

                    </div>

                    {/* Browser and Device Charts */}

                    <div className="analytics-chart-grid">

                        <div className="analytics-card">

                            <h3>Browser Analytics</h3>

                            <div className="small-chart">

                                {hasChartData(browserChart) ? (

                                    <Doughnut
                                        data={browserChart}
                                        options={doughnutOptions}
                                    />

                                ) : (

                                    <p>No browser data available.</p>

                                )}

                            </div>

                        </div>

                        <div className="analytics-card">

                            <h3>Device Analytics</h3>

                            <div className="small-chart">

                                {hasChartData(deviceChart) ? (

                                    <Doughnut
                                        data={deviceChart}
                                        options={doughnutOptions}
                                    />

                                ) : (

                                    <p>No device data available.</p>

                                )}

                            </div>

                        </div>

                    </div>

                    {/* Operating System Analytics */}

                    <div className="analytics-card">

                        <h3>Operating Systems</h3>

                        <div className="large-chart">

                            {hasChartData(
                                operatingSystemChart
                            ) ? (

                                <Bar
                                    data={operatingSystemChart}
                                    options={barOptions}
                                />

                            ) : (

                                <p>
                                    No operating system data
                                    available.
                                </p>

                            )}

                        </div>

                    </div>

                    {/* Top Pages */}

                    <div className="analytics-card">

                        <h3>Top Visited Pages</h3>

                        <div className="analytics-table-wrapper">

                            <table className="analytics-table">

                                <thead>

                                    <tr>
                                        <th>Rank</th>
                                        <th>Page URL</th>
                                        <th>Page Views</th>
                                    </tr>

                                </thead>

                                <tbody>

                                    {topPages.map((page, index) => (

                                        <tr key={index}>

                                            <td>{index + 1}</td>
                                            <td>{page.name}</td>
                                            <td>{page.count}</td>

                                        </tr>

                                    ))}

                                    {topPages.length === 0 && (

                                        <tr>

                                            <td colSpan={3}>
                                                No page data available.
                                            </td>

                                        </tr>

                                    )}

                                </tbody>

                            </table>

                        </div>

                    </div>

                    {/* Recent Activity */}

                    <div className="analytics-card">

                        <h3>Recent Visitor Activity</h3>

                        <p className="analytics-note">
                            Latest 10 recorded events.
                            Timestamps displayed in IST.
                        </p>

                        <div className="analytics-table-wrapper">

                            <table className="analytics-table">

                                <thead>

                                    <tr>
                                        <th>Page</th>
                                        <th>Visitor ID</th>
                                        <th>Browser</th>
                                        <th>Device</th>
                                        <th>Operating System</th>
                                        <th>Time (IST)</th>
                                    </tr>

                                </thead>

                                <tbody>

                                    {recentTraffic.map(
                                        (traffic, index) => (

                                        <tr
                                            key={
                                                traffic._id ??
                                                index
                                            }
                                        >

                                            <td>
                                                {traffic.pageTitle ||
                                                 traffic.pageUrl}
                                            </td>

                                            <td>
                                                {traffic.visitorId
                                                    ? traffic.visitorId
                                                        .substring(0, 8)
                                                    : "--"}
                                            </td>

                                            <td>
                                                {traffic.browser}
                                            </td>

                                            <td>
                                                {traffic.device}
                                            </td>

                                            <td>
                                                {traffic.operatingSystem}
                                            </td>

                                            <td>
                                                {formatDate(
                                                    traffic.timestamp
                                                )}
                                            </td>

                                        </tr>

                                    ))}

                                    {recentTraffic.length === 0 && (

                                        <tr>

                                            <td colSpan={6}>
                                                No traffic recorded yet.
                                            </td>

                                        </tr>

                                    )}

                                </tbody>

                            </table>

                        </div>

                    </div>

                </>
            )}

        </div>
    );
}