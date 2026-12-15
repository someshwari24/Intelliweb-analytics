
import { useState } from "react";
import Papa from "papaparse";
//new code
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";

import api from "../api";

import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Tooltip,
    Legend
} from "chart.js";

import { Line } from "react-chartjs-2";
import "./CSVAnalytics.css";

ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Tooltip,
    Legend
);

const CONFIG = {
    hourly: {
        minimum: "72 completed hours",
        forecast: "Next 24 Hours"
    },
    daily: {
        minimum: "14 completed days",
        forecast: "Next 7 Days"
    },
    monthly: {
        minimum: "12 completed months",
        forecast: "Next 3 Months"
    }
};

const chartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    interaction: {
        mode: "index",
        intersect: false
    },
    scales: {
        x: {
            ticks: {
                maxTicksLimit: 12
            }
        },
        y: {
            beginAtZero: true
        }
    }
};

function aggregateRecords(records, period) {

    const grouped = new Map();

    records.forEach(row => {

        let date = new Date(row.date);
        let key;

        if (period === "hourly") {

            key = date.toISOString().slice(0, 13) + ":00";

        } else if (period === "daily") {

            key = date.toISOString().slice(0, 10);

        } else if (period === "weekly") {

            const day = date.getUTCDay();

            date.setUTCDate(
                date.getUTCDate() - ((day + 6) % 7)
            );

            key = date.toISOString().slice(0, 10);

        } else {

            key = date.toISOString().slice(0, 7);
        }

        if (!grouped.has(key)) {

            grouped.set(key, {
                date: key,
                pageViews: 0,
                visitors: 0,
                sessions: 0
            });
        }

        const item = grouped.get(key);

        item.pageViews += row.pageViews;
        item.visitors += row.visitors;
        item.sessions += row.sessions;
    });

    return Array.from(grouped.values());
}

function StatCard({ label, value }) {

    return (
        <div className="csv-card">
            <p>{label}</p>
            <h3>{value ?? "N/A"}</h3>
        </div>
    );
}

function downloadFile(content, filename, type) {

    const blob = new Blob([content], { type });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function CSVAnalytics() {

    const [records, setRecords] = useState([]);
    const [filename, setFilename] = useState("");
    const [error, setError] = useState("");
    const [analysisError, setAnalysisError] = useState("");

    const [period, setPeriod] = useState("daily");
    const [predictionType, setPredictionType] = useState("daily");

    const [result, setResult] = useState(null);
    const [loading, setLoading] = useState(false);
    const [uploading, setUploading] = useState(false);

    const handleUpload = event => {

        const file = event.target.files[0];

        if (!file) return;

        setRecords([]);
        setFilename("");
        setError("");
        setAnalysisError("");
        setResult(null);

        if (!file.name.toLowerCase().endsWith(".csv")) {

            setError("Please upload a CSV file.");
            return;
        }

        if (file.size > 10 * 1024 * 1024) {

            setError("File size must be below 10 MB.");
            return;
        }

        setUploading(true);

        Papa.parse(file, {

            header: true,
            skipEmptyLines: "greedy",

            transformHeader: header =>
                header.trim().toLowerCase(),

            complete: parsed => {

                setUploading(false);

                if (parsed.errors.length > 0) {

                    setError("Invalid CSV format.");
                    return;
                }

                const headers = parsed.meta.fields || [];

                const dateColumn = headers.includes("timestamp")
                    ? "timestamp"
                    : "date";

                const required = [
                    dateColumn,
                    "page_views",
                    "visitors",
                    "sessions"
                ];

                if (!required.every(
                    column => headers.includes(column)
                )) {

                    setError(
                        "Required columns: date or timestamp, " +
                        "page_views, visitors, sessions."
                    );

                    return;
                }

                if (parsed.data.length > 20000) {

                    setError("Maximum 20,000 records allowed.");
                    return;
                }

                const data = parsed.data.map(row => {

                    let timestamp = String(
                        row[dateColumn] || ""
                    ).trim().replace(" ", "T");

                    if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) {

                        timestamp += "T00:00:00Z";

                    } else if (
                        !/(Z|[+-]\d{2}:\d{2})$/i.test(timestamp)
                    ) {

                        timestamp += "Z";
                    }

                    const values = [
                        row.page_views,
                        row.visitors,
                        row.sessions
                    ];

                    const valid = values.every(value =>
                        String(value ?? "").trim() !== "" &&
                        Number.isSafeInteger(Number(value)) &&
                        Number(value) >= 0 &&
                        Number(value) <= 1000000000
                    );

                    return {
                        date: new Date(timestamp),
                        pageViews: Number(row.page_views),
                        visitors: Number(row.visitors),
                        sessions: Number(row.sessions),
                        valid
                    };
                });

                if (
                    data.length === 0 ||
                    data.some(row =>
                        !row.valid ||
                        Number.isNaN(row.date.getTime())
                    )
                ) {

                    setError("Dataset contains invalid records.");
                    return;
                }

                data.sort((a, b) => a.date - b.date);

                const timestamps = new Set(
                    data.map(row => row.date.getTime())
                );

                if (timestamps.size !== data.length) {

                    setError("Duplicate timestamps found.");
                    return;
                }

                setRecords(data);
                setFilename(file.name);
            },

            error: () => {

                setUploading(false);
                setError("Unable to read the CSV file.");
            }
        });
    };

    const analyzeDataset = async () => {

        if (!records.length) return;

        try {

            setLoading(true);
            setAnalysisError("");
            setResult(null);

            const response = await api.post(
                "/csv/analyze",
                {
                    type: predictionType,
                    records: records.map(row => ({
                        date: row.date.toISOString(),
                        pageViews: row.pageViews,
                        visitors: row.visitors,
                        sessions: row.sessions
                    }))
                }
            );

            if (!response.data?.success) {

                throw new Error(
                    response.data?.message ||
                    "CSV analysis failed."
                );
            }

            setResult(response.data);

        } catch (err) {

            setAnalysisError(
                err.response?.data?.message ||
                err.message ||
                "Unable to analyze dataset."
            );

        } finally {

            setLoading(false);
        }
    };

    const totalViews = records.reduce(
        (sum, row) => sum + row.pageViews, 0
    );

    const totalVisitors = records.reduce(
        (sum, row) => sum + row.visitors, 0
    );

    const totalSessions = records.reduce(
        (sum, row) => sum + row.sessions, 0
    );

    const grouped = aggregateRecords(records, period);

    const historicalChart = {

        labels: grouped.map(row => row.date),

        datasets: [
            {
                label: "Page Views",
                data: grouped.map(row => row.pageViews),
                borderColor: "#6366f1",
                pointRadius: 0,
                tension: 0.2
            },
            {
                label: "Visitor Count Sum",
                data: grouped.map(row => row.visitors),
                borderColor: "#10b981",
                pointRadius: 0,
                tension: 0.2
            },
            {
                label: "Session Count Sum",
                data: grouped.map(row => row.sessions),
                borderColor: "#f59e0b",
                pointRadius: 0,
                tension: 0.2
            }
        ]
    };

    const historical = result?.historicalTraffic || [];
    const predictions = result?.predictions || [];
    const testing = result?.testResults || [];

    const anomalies =
        result?.anomalyDetection?.records || [];

    const alerts = result?.alerts || [];

    const predictionChart = {

        labels: [
            ...historical.map(row => row.date),
            ...predictions.map(row => row.date)
        ],

        datasets: [
            {
                label: "Historical Traffic",
                data: [
                    ...historical.map(row => row.pageViews),
                    ...predictions.map(() => null)
                ],
                borderColor: "#2563eb",
                tension: 0.2,
                pointRadius: 2
            },
            {
                label: "Predicted Traffic",
                data: [
                    ...historical.map((row, index) =>
                        index === historical.length - 1
                            ? row.pageViews
                            : null
                    ),
                    ...predictions.map(
                        row => row.predictedPageViews
                    )
                ],
                borderColor: "#10b981",
                borderDash: [6, 4],
                tension: 0.2,
                pointRadius: 3
            }
        ]
    };

    const evaluationChart = {

        labels: testing.map(row => row.date),

        datasets: [
            {
                label: "Actual Traffic",
                data: testing.map(row => row.actual),
                borderColor: "#2563eb",
                pointRadius: 0,
                tension: 0.2
            },
            {
                label: "Model Prediction",
                data: testing.map(row => row.predicted),
                borderColor: "#f59e0b",
                pointRadius: 0,
                tension: 0.2
            }
        ]
    };

    const exportCSV = (rows, name) => {

        downloadFile(
            Papa.unparse(rows, {
                escapeFormulae: true
            }),
            name,
            "text/csv;charset=utf-8"
        );
    };

    const exportReport = () => {

        downloadFile(
            JSON.stringify({
                dataset: filename,
                totalRecords: records.length,
                totalPageViews: totalViews,
                visitorCountSum: totalVisitors,
                sessionCountSum: totalSessions,
                datasetStart: records[0]?.date,
                datasetEnd: records[records.length - 1]?.date,
                generatedAt: new Date().toISOString(),
                ...result
            }, null, 2),
            "csv_research_report.json",
            "application/json"
        );
    };
    //new code

const exportPDF = () => {

    if (!result) return;

    const doc = new jsPDF();

    doc.setFontSize(22);
    doc.setTextColor(30, 64, 175);
    doc.text("IntelliWeb Analytics", 14, 20);

    doc.setFontSize(15);
    doc.setTextColor(0, 0, 0);
    doc.text("CSV Traffic Analysis Report", 14, 30);

    doc.setFontSize(10);

    const fileLines = doc.splitTextToSize(
        "Dataset: " + filename,
        180
    );

    doc.text(fileLines, 14, 40);

    let y = 40 + fileLines.length * 5;

    doc.text(
        "Generated: " + new Date().toISOString(),
        14, y
    );

    y += 10;

    const addTable = (title, headers, rows) => {

        if (y > 250) {
            doc.addPage();
            y = 20;
        }

        doc.setFontSize(13);
        doc.setTextColor(30, 64, 175);
        doc.text(title, 14, y);

        autoTable(doc, {
            startY: y + 5,
            head: [headers],
            body: rows,
            theme: "grid",
            styles: {
                fontSize: 9,
                cellPadding: 3
            },
            headStyles: {
                fillColor: [30, 64, 175]
            }
        });

        y = doc.lastAutoTable.finalY + 15;
    };

    addTable(
        "1. Dataset Summary",
        ["Metric", "Value"],
        [
            ["Total Records", records.length],
            ["Total Page Views", totalViews],
            ["Visitor Count Sum", totalVisitors],
            ["Session Count Sum", totalSessions],
            ["Start Date", records[0].date.toISOString()],
            ["End Date", records[records.length - 1].date.toISOString()],
            ["Timezone", "UTC"]
        ]
    );

    addTable(
        "2. Prediction Summary",
        ["Metric", "Value"],
        [
            ["Algorithm", result.predictionModel],
            ["Prediction Type", result.predictionType],
            ["Historical Periods", result.historicalPeriods],
            ["Forecast Periods", result.forecastPeriods],
            ["Total Predicted Traffic", result.totalPredictedTraffic],
            ["Average Predicted Traffic", result.averagePredictedTraffic]
        ]
    );

    addTable(
        "3. Model Evaluation",
        ["Metric", "Value"],
        [
            ["MAE", result.evaluation?.mae ?? "N/A"],
            ["RMSE", result.evaluation?.rmse ?? "N/A"],
            ["R-Squared", result.evaluation?.r2 ?? "N/A"],
            ["Training Samples", result.evaluation?.trainingSamples],
            ["Testing Samples", result.evaluation?.testingSamples]
        ]
    );

    addTable(
        "4. Future Traffic Forecast",
        ["S.No", "Date (UTC)", "Predicted Page Views"],
        predictions.map((row, index) => [
            index + 1,
            row.date,
            row.predictedPageViews
        ])
    );

    addTable(
        "5. Anomaly Detection Summary",
        ["Metric", "Value"],
        [
            ["Algorithm", "Isolation Forest"],
            ["Contamination", "5%"],
            ["Evaluated Periods", result.anomalyDetection.evaluatedPeriods],
            ["Normal Periods", result.anomalyDetection.normalPeriods],
            ["Detected Anomalies", result.anomalyDetection.anomalyCount],
            ["Anomaly Rate", result.anomalyDetection.anomalyRate + "%"]
        ]
    );

    addTable(
        "6. Detected Anomalies",
        ["Date", "Actual", "Expected", "Type", "Severity"],
        anomalies.length
            ? anomalies.map(row => [
                row.date.slice(0, 16).replace("T", " "),
                row.pageViews,
                row.expectedTraffic,
                row.anomalyType.replaceAll("_", " "),
                row.severity
            ])
            : [["No anomalies detected", "-", "-", "-", "-"]]
    );

    addTable(
        "7. Dataset Alerts",
        ["Date", "Severity", "Message"],
        alerts.length
            ? alerts.map(row => [
                row.date.slice(0, 16).replace("T", " "),
                row.severity,
                row.message
            ])
            : [["-", "-", "No alerts generated"]]
    );

    addTable(
        "8. Model Testing Results",
        ["Date", "Actual Traffic", "Predicted Traffic"],
        testing.map(row => [
            row.date,
            row.actual,
            row.predicted
        ])
    );

    // Include dashboard graphs
    const charts = document.querySelectorAll(
        ".csv-page .csv-chart-area canvas"
    );

    const chartTitles = [
        "Historical Traffic Trend",
        "Traffic Prediction",
        "Actual vs Predicted Traffic"
    ];

    charts.forEach((canvas, index) => {

        if (!canvas.width || !canvas.height) return;

        doc.addPage();

        doc.setFontSize(16);
        doc.setTextColor(30, 64, 175);

        doc.text(
            chartTitles[index] || "Traffic Analysis Graph",
            14, 20
        );

        const image = canvas.toDataURL("image/png");

        const ratio = canvas.width / canvas.height;

        const width = Math.min(182, 240 * ratio);
        const height = width / ratio;

        doc.addImage(
            image,
            "PNG",
            14,
            35,
            width,
            height
        );
    });

    doc.addPage();

    doc.setFontSize(16);
    doc.setTextColor(30, 64, 175);
    doc.text("Research Notes", 14, 20);

    doc.setFontSize(11);
    doc.setTextColor(0, 0, 0);

    const notes = [
        "This report is generated from an uploaded historical CSV dataset.",
        "Traffic forecasting uses Random Forest Regression.",
        "Anomaly detection uses Isolation Forest.",
        "Forecasts begin after the last complete historical period.",
        "Anomaly rate represents flagged periods, not detection accuracy.",
        "Prediction results are estimates and depend on dataset quality.",
        "Dataset alerts are historical notifications and do not send emails."
    ];

    let noteY = 35;

    notes.forEach(note => {

        const lines = doc.splitTextToSize(note, 180);

        doc.text(lines, 14, noteY);

        noteY += lines.length * 6 + 5;
    });

    // Page numbers
    const pages = doc.getNumberOfPages();

    for (let i = 1; i <= pages; i++) {

        doc.setPage(i);

        doc.setFontSize(9);
        doc.setTextColor(120, 120, 120);

        doc.text(
            "IntelliWeb Analytics | Research Report",
            14, 287
        );

        doc.text(
            `${i} / ${pages}`,
            195, 287,
            { align: "right" }
        );
    }

    doc.save("IntelliWeb_Analytics_Research_Report.pdf");
};


    return (

        <div className="csv-page">

            <h2>CSV Analytics</h2>

            <p className="text-body-secondary">
                Analyze historical website traffic,
                forecast future trends and detect anomalies
                using uploaded CSV datasets.
            </p>

            <div className="csv-upload">

                <h4>Upload Traffic Dataset</h4>

                <p>
                    Required columns: date or timestamp,
                    page_views, visitors and sessions.
                </p>

                <input
                    type="file"
                    accept=".csv"
                    className="form-control"
                    disabled={loading || uploading}
                    onChange={handleUpload}
                />

                {uploading && (
                    <p className="mt-3">
                        Reading dataset...
                    </p>
                )}

                {filename && (
                    <p className="text-success mt-3">
                        Successfully loaded: {filename}
                    </p>
                )}

                {error && (
                    <p className="text-danger mt-3">
                        {error}
                    </p>
                )}

            </div>

            {records.length > 0 && (
                <>

                    <div className="csv-stats">

                        <StatCard
                            label="Total Page Views"
                            value={totalViews.toLocaleString()}
                        />

                        <StatCard
                            label="Visitor Count Sum"
                            value={totalVisitors.toLocaleString()}
                        />

                        <StatCard
                            label="Session Count Sum"
                            value={totalSessions.toLocaleString()}
                        />

                        <StatCard
                            label="Total Records"
                            value={records.length.toLocaleString()}
                        />

                    </div>

                    <div className="csv-card">

                        <h4>Dataset Information</h4>

                        <p>
                            Start: {records[0].date.toISOString()}
                        </p>

                        <p>
                            End: {
                                records[records.length - 1]
                                    .date.toISOString()
                            }
                        </p>

                        <p className="mb-0">
                            Timezone: UTC | Data source: Uploaded CSV
                        </p>

                    </div>

                    <div className="csv-card">

                        <div className="csv-toolbar">

                            <h4>Historical Traffic Trend</h4>

                            <div className="csv-filters">

                                {[
                                    "hourly",
                                    "daily",
                                    "weekly",
                                    "monthly"
                                ].map(item => (

                                    <button
                                        key={item}
                                        className={
                                            period === item
                                                ? "btn btn-primary"
                                                : "btn btn-outline-primary"
                                        }
                                        onClick={() => setPeriod(item)}
                                    >
                                        {item.charAt(0).toUpperCase()
                                            + item.slice(1)}
                                    </button>

                                ))}

                            </div>

                        </div>

                        <p>
                            Traffic counts summed by selected interval.
                            Boundary periods may be incomplete.
                        </p>

                        <div className="csv-chart-area">

                            <Line
                                data={historicalChart}
                                options={chartOptions}
                            />

                        </div>

                    </div>

                    <div className="csv-card">

                        <h4>Dataset Preview</h4>

                        <p>
                            Showing first 10 of {records.length} records
                        </p>

                        <div className="table-responsive">

                            <table className="table table-striped">

                                <thead>
                                    <tr>
                                        <th>Timestamp (UTC)</th>
                                        <th>Page Views</th>
                                        <th>Visitors</th>
                                        <th>Sessions</th>
                                    </tr>
                                </thead>

                                <tbody>

                                    {records.slice(0, 10).map(row => (

                                        <tr key={row.date.toISOString()}>

                                            <td>
                                                {row.date.toISOString()
                                                    .slice(0, 16)
                                                    .replace("T", " ")}
                                            </td>

                                            <td>{row.pageViews}</td>
                                            <td>{row.visitors}</td>
                                            <td>{row.sessions}</td>

                                        </tr>

                                    ))}

                                </tbody>

                            </table>

                        </div>

                    </div>

                    <div className="csv-card">

                        <h4>AI Traffic Prediction</h4>

                        <p>
                            Random Forest Regression and
                            Isolation Forest analysis.
                        </p>

                        <div className="csv-controls">

                            <div>

                                <label>Prediction Type</label>

                                <select
                                    className="form-select"
                                    value={predictionType}
                                    disabled={loading}
                                    onChange={event => {

                                        setPredictionType(
                                            event.target.value
                                        );

                                        setResult(null);
                                        setAnalysisError("");
                                    }}
                                >
                                    <option value="hourly">
                                        Hourly Prediction
                                    </option>

                                    <option value="daily">
                                        Daily Prediction
                                    </option>

                                    <option value="monthly">
                                        Monthly Prediction
                                    </option>
                                </select>

                            </div>

                            <div>

                                <label>Forecast Period</label>

                                <input
                                    className="form-control"
                                    value={
                                        CONFIG[predictionType].forecast
                                    }
                                    readOnly
                                />

                            </div>

                        </div>

                        <p className="mt-3">
                            Minimum historical data: {
                                CONFIG[predictionType].minimum
                            }
                        </p>

                        <button
                            className="btn btn-primary"
                            disabled={loading || uploading}
                            onClick={analyzeDataset}
                        >
                            {loading
                                ? "Training and Analyzing..."
                                : "Analyze Dataset"}
                        </button>

                        {loading && (

                            <div className="csv-loading mt-3">

                                <div
                                    className="spinner-border text-primary"
                                    role="status"
                                />

                                <p>
                                    Training prediction model and
                                    detecting historical anomalies.
                                    Please wait...
                                </p>

                            </div>

                        )}

                        {analysisError && (

                            <div className="alert alert-danger mt-3">
                                {analysisError}
                            </div>

                        )}

                    </div>

                    {result && (

                        <>

                            <div className="alert alert-info">

                                These results are generated from the
                                uploaded dataset. Forecasts begin after
                                the last complete historical period,
                                not necessarily today's date.

                            </div>

                            <div className="csv-stats">

                                <StatCard
                                    label="Total Predicted Page Views"
                                    value={result.totalPredictedTraffic}
                                />

                                <StatCard
                                    label="Average Predicted Traffic"
                                    value={result.averagePredictedTraffic}
                                />

                                <StatCard
                                    label="Historical Periods"
                                    value={result.historicalPeriods}
                                />

                                <StatCard
                                    label="Forecast Periods"
                                    value={result.forecastPeriods}
                                />

                            </div>

                            <div className="csv-card">

                                <h4>Traffic Forecast</h4>

                                <p>
                                    Model: {result.predictionModel}
                                    {" | "} UTC
                                </p>

                                <div className="csv-chart-area">

                                    <Line
                                        data={predictionChart}
                                        options={chartOptions}
                                    />

                                </div>

                            </div>

                            <div className="csv-card">

                                <h4>Model Evaluation</h4>

                                <div className="csv-evaluation">

                                    <StatCard
                                        label="MAE"
                                        value={result.evaluation?.mae}
                                    />

                                    <StatCard
                                        label="RMSE"
                                        value={result.evaluation?.rmse}
                                    />

                                    <StatCard
                                        label="R² Score"
                                        value={result.evaluation?.r2}
                                    />

                                </div>

                                <p>
                                    Training Samples: {
                                        result.evaluation?.trainingSamples
                                    }
                                    {" | "}
                                    Testing Samples: {
                                        result.evaluation?.testingSamples
                                    }
                                </p>

                                <p>
                                    Chronological 80:20 split with
                                    recursive testing.
                                </p>

                                <h5>Actual vs Predicted Traffic</h5>

                                <div className="csv-chart-area">

                                    <Line
                                        data={evaluationChart}
                                        options={chartOptions}
                                    />

                                </div>

                            </div>

                            <div className="csv-card">

                                <h4>Future Traffic Forecast</h4>

                                <div className="table-responsive">

                                    <table className="table table-striped">

                                        <thead>
                                            <tr>
                                                <th>S.No</th>
                                                <th>Period (UTC)</th>
                                                <th>Predicted Page Views</th>
                                            </tr>
                                        </thead>

                                        <tbody>

                                            {predictions.map((row, index) => (

                                                <tr key={row.date}>
                                                    <td>{index + 1}</td>
                                                    <td>{row.date}</td>
                                                    <td>
                                                        {row.predictedPageViews}
                                                    </td>
                                                </tr>

                                            ))}

                                        </tbody>

                                    </table>

                                </div>

                            </div>

                            <div className="csv-card">

                                <h4>Anomaly Detection</h4>

                                <p>
                                    Model: Isolation Forest |
                                    Contamination: 5%
                                </p>

                                <div className="csv-stats">

                                    <StatCard
                                        label="Evaluated Periods"
                                        value={
                                            result.anomalyDetection
                                                .evaluatedPeriods
                                        }
                                    />

                                    <StatCard
                                        label="Normal Periods"
                                        value={
                                            result.anomalyDetection
                                                .normalPeriods
                                        }
                                    />

                                    <StatCard
                                        label="Detected Anomalies"
                                        value={
                                            result.anomalyDetection
                                                .anomalyCount
                                        }
                                    />

                                    <StatCard
                                        label="Anomaly Rate"
                                        value={
                                            result.anomalyDetection
                                                .anomalyRate + "%"
                                        }
                                    />

                                </div>

                                <p>
                                    Anomaly rate is the percentage of
                                    evaluated periods flagged, not
                                    detection accuracy.
                                </p>

                                {anomalies.length === 0 ? (

                                    <p className="text-success">
                                        No anomalies met the detection
                                        thresholds.
                                    </p>

                                ) : (

                                    <div className="table-responsive csv-scroll">

                                        <table className="table table-striped">

                                            <thead>
                                                <tr>
                                                    <th>Timestamp</th>
                                                    <th>Actual</th>
                                                    <th>Expected</th>
                                                    <th>Score</th>
                                                    <th>Type</th>
                                                    <th>Severity</th>
                                                </tr>
                                            </thead>

                                            <tbody>

                                                {anomalies.map(row => (

                                                    <tr key={row.date}>

                                                        <td>
                                                            {row.date
                                                                .slice(0, 16)
                                                                .replace("T", " ")}
                                                        </td>

                                                        <td>{row.pageViews}</td>

                                                        <td>
                                                            {row.expectedTraffic}
                                                        </td>

                                                        <td>
                                                            {row.anomalyScore}
                                                        </td>

                                                        <td>
                                                            {row.anomalyType
                                                                .replaceAll("_", " ")}
                                                        </td>

                                                        <td>

                                                            <span className={
                                                                "csv-severity csv-"
                                                                + row.severity
                                                            }>
                                                                {row.severity}
                                                            </span>

                                                        </td>

                                                    </tr>

                                                ))}

                                            </tbody>

                                        </table>

                                    </div>

                                )}

                            </div>

                            <div className="csv-card">

                                <h4>Dataset Alerts</h4>

                                <p>
                                    Historical notifications generated
                                    from CSV anomalies. No emails are sent.
                                </p>

                                {alerts.length === 0 ? (

                                    <p className="text-success">
                                        No dataset alerts generated.
                                    </p>

                                ) : (

                                    <div className="csv-scroll">

                                        {alerts.map((item, index) => (

                                            <div
                                                key={index}
                                                className={
                                                    "csv-alert csv-alert-"
                                                    + item.severity
                                                }
                                            >

                                                <strong>
                                                    {item.severity.toUpperCase()}
                                                    {" ALERT"}
                                                </strong>

                                                <p>{item.message}</p>

                                                <small>{item.date}</small>

                                            </div>

                                        ))}

                                    </div>

                                )}

                            </div>

                            <div className="csv-card">

                                <h4>Export Research Results</h4>

                                <p>
                                    Download model results for
                                    documentation and research analysis.
                                </p>

                                <div className="csv-filters">

                                    <button
                                        className="btn btn-outline-primary"
                                        onClick={() => exportCSV(
                                            predictions,
                                            "traffic_predictions.csv"
                                        )}
                                    >
                                        Export Predictions
                                    </button>

                                    <button
                                        className="btn btn-outline-primary"
                                        onClick={() => exportCSV(
                                            testing,
                                            "model_evaluation.csv"
                                        )}
                                    >
                                        Export Testing Results
                                    </button>

                                    <button
                                        className="btn btn-outline-primary"
                                        disabled={!anomalies.length}
                                        onClick={() => exportCSV(
                                            anomalies,
                                            "traffic_anomalies.csv"
                                        )}
                                    >
                                        Export Anomalies
                                    </button>

                                    <button
                                        className="btn btn-outline-primary"
                                        disabled={!alerts.length}
                                        onClick={() => exportCSV(
                                            alerts,
                                            "dataset_alerts.csv"
                                        )}
                                    >
                                        Export Alerts
                                    </button>

                                    <button
                                        className="btn btn-outline-success"
                                        onClick={exportReport}
                                    >
                                            Download JSON Report
                                    </button>

                                    <button
                                        className="btn btn-success"
                                        onClick={exportPDF}
                                    >
                                    Download PDF Report
                                    </button>

                                </div>

                            </div>

                        </>

                    )}

                </>

            )}

        </div>

    );
}
