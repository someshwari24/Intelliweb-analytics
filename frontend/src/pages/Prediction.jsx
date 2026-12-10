import { useState, useEffect } from "react";

import {
    Link,
    useSearchParams
} from "react-router-dom";

import api from "../api";

import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Title,
    Tooltip,
    Legend,
    Filler
} from "chart.js";

import { Line } from "react-chartjs-2";

import "./Prediction.css";


ChartJS.register(
    CategoryScale,
    LinearScale,
    PointElement,
    LineElement,
    Title,
    Tooltip,
    Legend,
    Filler
);


// Prediction configurations
const CONFIG = {

    hourly: {

        label: "Hourly Prediction",

        forecast: "Next 24 Hours",

        minimum: "72 completed hours",

        unit: "Hour",

        description:
            "Predict website traffic for each upcoming hour."

    },

    daily: {

        label: "Daily Prediction",

        forecast: "Next 7 Days",

        minimum: "14 completed days",

        unit: "Day",

        description:
            "Predict website traffic for each upcoming day."

    },

    monthly: {

        label: "Monthly Prediction",

        forecast: "Next 3 Months",

        minimum: "12 completed months",

        unit: "Month",

        description:
            "Predict website traffic for each upcoming month."

    }

};


export default function Prediction() {

    const [searchParams] = useSearchParams();

    const requestedId =
        searchParams.get("websiteId");

    const [websites, setWebsites] =
        useState([]);

    const [websiteId, setWebsiteId] =
        useState("");

    const [predictionType, setPredictionType] =
        useState("hourly");

    const [demo, setDemo] =
        useState(false);

    const [result, setResult] =
        useState(null);

    const [loading, setLoading] =
        useState(false);

    const [websiteLoading, setWebsiteLoading] =
        useState(true);

    const [error, setError] =
        useState("");

    const config = CONFIG[predictionType];


    // Load verified websites
    useEffect(() => {

        let active = true;

        const loadWebsites = async () => {

            try {

                setWebsiteLoading(true);

                setError("");

                const response =
                    await api.get("/websites");

                const data =
                    Array.isArray(response.data)
                        ? response.data
                        : response.data?.websites;

                if (!Array.isArray(data)) {

                    throw new Error(
                        "Invalid website response"
                    );

                }

                const verified = data.filter(

                    website =>
                        website.isVerified === true

                );

                if (!active) return;

                setWebsites(verified);

                const selected = verified.find(

                    website =>
                        website._id === requestedId

                );

                setWebsiteId(

                    selected?._id ||
                    verified[0]?._id ||
                    ""

                );

            } catch (err) {

                if (!active) return;

                setError(

                    err.response?.data?.message ||
                    "Unable to load websites"

                );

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

    }, [requestedId]);


    // Reset prediction result
    const resetResult = () => {

        setResult(null);

        setError("");

    };


    // Generate prediction
    const generatePrediction = async () => {

        if (!websiteId) {

            setError(
                "Please select a verified website"
            );

            return;

        }

        try {

            setLoading(true);

            setError("");

            setResult(null);

            const response = await api.get(

                `/prediction/${websiteId}`,

                {

                    params: {

                        type: predictionType,

                        demo: demo

                    }

                }

            );

            setResult(response.data);

        } catch (err) {

            console.error(
                "Prediction error:",
                err.response?.status,
                err.response?.data
            );

            const data = err.response?.data;

            if (data?.requiredPeriods != null) {

                setError(

                    `${data.message} ` +

                    `Available: ${data.availablePeriods} ` +
                    `${data.unit}. ` +

                    `Required: ${data.requiredPeriods} ` +
                    `${data.unit}. ` +

                    `Enable Demo Mode to test the model.`

                );

            } else {

                setError(

                    data?.message ||
                    "Unable to generate prediction"

                );

            }

        } finally {

            setLoading(false);

        }

    };


    // Historical traffic
    const historical =
        result?.historicalTraffic || [];

    // Future predictions
    const predictions =
        result?.predictions || [];

    const lastActual =
        historical[historical.length - 1]?.pageViews;


    // Historical vs predicted traffic chart
    const chartData = {

        labels: [

            ...historical.map(
                item => item.date
            ),

            ...predictions.map(
                item => item.date
            )

        ],

        datasets: [

            {

                label: "Historical Traffic",

                data: [

                    ...historical.map(
                        item => item.pageViews
                    ),

                    ...predictions.map(
                        () => null
                    )

                ],

                borderColor: "#2563eb",

                backgroundColor:
                    "rgba(37,99,235,0.1)",

                tension: 0.3,

                pointRadius: 3,

                fill: false

            },

            {

                label: "Predicted Traffic",

                data: [

                    ...historical.map(

                        (_, index) =>

                            index === historical.length - 1
                                ? lastActual
                                : null

                    ),

                    ...predictions.map(

                        item =>
                            item.predictedPageViews

                    )

                ],

                borderColor: "#10b981",

                backgroundColor:
                    "rgba(16,185,129,0.1)",

                borderDash: [6, 4],

                tension: 0.3,

                pointRadius: 4,

                fill: false

            }

        ]

    };


    // Evaluation chart
    const testResults =
        result?.testResults || [];

    const evaluationChart = {

        labels: testResults.map(
            item => item.date
        ),

        datasets: [

            {

                label: "Actual Traffic",

                data: testResults.map(
                    item => item.actual
                ),

                borderColor: "#2563eb",

                tension: 0.3

            },

            {

                label: "Model Prediction",

                data: testResults.map(
                    item => item.predicted
                ),

                borderColor: "#f59e0b",

                tension: 0.3

            }

        ]

    };


    // Chart options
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
            }

        },

        scales: {

            x: {

                ticks: {
                    maxTicksLimit: 12
                }

            },

            y: {

                beginAtZero: true,

                ticks: {
                    precision: 0
                },

                title: {

                    display: true,

                    text: "Page Views"

                }

            }

        }

    };


    return (

        <div className="prediction-container">

            {/* Header */}

            <div className="prediction-header">

                <div>

                    <h1>AI Traffic Prediction</h1>

                    <p>
                        Predict hourly, daily and monthly
                        website traffic using machine learning.
                    </p>

                </div>

                <Link
                    to="/dashboard"
                    className="btn btn-outline-primary"
                >
                    Back to Dashboard
                </Link>

            </div>


            {/* Prediction Configuration */}

            <div className="prediction-card">

                <h3>Prediction Configuration</h3>

                <div className="prediction-filters">

                    {/* Website Selection */}

                    <div className="prediction-field">

                        <label>Select Website</label>

                        <select
                            value={websiteId}
                            disabled={
                                loading || websiteLoading
                            }
                            onChange={e => {

                                setWebsiteId(
                                    e.target.value
                                );

                                resetResult();

                            }}
                        >

                            {websiteLoading && (

                                <option value="">
                                    Loading websites...
                                </option>

                            )}

                            {!websiteLoading &&
                                websites.length === 0 && (

                                <option value="">
                                    No verified websites
                                </option>

                            )}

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


                    {/* Prediction Type */}

                    <div className="prediction-field">

                        <label>Prediction Type</label>

                        <select
                            value={predictionType}
                            disabled={loading}
                            onChange={e => {

                                setPredictionType(
                                    e.target.value
                                );

                                resetResult();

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


                    {/* Forecast Period */}

                    <div className="prediction-field">

                        <label>Forecast Period</label>

                        <input
                            type="text"
                            value={config.forecast}
                            readOnly
                        />

                    </div>

                </div>


                {/* Prediction Information */}

                <div className="prediction-info">

                    <h5>{config.label}</h5>

                    <p>{config.description}</p>

                    <p>

                        <strong>
                            Minimum Historical Data:
                        </strong>

                        {" "}

                        {config.minimum}

                    </p>

                    <p>

                        <strong>Algorithm:</strong>

                        {" Random Forest Regression"}

                    </p>

                    <p>

                        <strong>Time Zone:</strong>

                        {" UTC"}

                    </p>

                </div>


                {/* Demo Mode */}

                <div className="demo-option">

                    <label>

                        <input
                            type="checkbox"
                            checked={demo}
                            disabled={loading}
                            onChange={e => {

                                setDemo(
                                    e.target.checked
                                );

                                resetResult();

                            }}
                        />

                        Enable Demo Mode

                    </label>

                    <p>

                        Use synthetic historical data
                        when sufficient real traffic
                        data is unavailable.

                    </p>

                </div>


                {/* Generate Button */}

                <button
                    className="prediction-button"
                    onClick={generatePrediction}
                    disabled={
                        loading ||
                        websiteLoading ||
                        !websiteId
                    }
                >

                    {loading
                        ? "Training Model..."
                        : "Generate Prediction"}

                </button>

            </div>


            {/* Error Message */}

            {error && (

                <div className="alert alert-warning">

                    {error}

                </div>

            )}


            {/* Loading */}

            {loading && (

                <div className="prediction-card">

                    <h4>
                        Training machine learning model...
                    </h4>

                    <p>

                        Processing historical traffic,
                        extracting features and
                        generating predictions.

                    </p>

                </div>

            )}


            {/* Prediction Results */}

            {result && (

                <>

                    {/* Demo Warning */}

                    {result.dataSource === "synthetic" && (

                        <div className="alert alert-warning">

                            Demo Mode: These predictions
                            use synthetic data, not
                            actual website traffic.

                        </div>

                    )}


                    {/* Experimental Forecast Warning */}

                    <div className="alert alert-info">

                        Predictions are estimates.
                        Accuracy depends on historical
                        traffic quality and quantity.

                    </div>


                    {/* Summary Cards */}

                    <div className="prediction-metrics">

                        <div className="prediction-metric">

                            <h6>
                                Total Predicted Traffic
                            </h6>

                            <h2>

                                {result.totalPredictedTraffic}

                            </h2>

                        </div>


                        <div className="prediction-metric">

                            <h6>

                                Average per {config.unit}

                            </h6>

                            <h2>

                                {result.averagePredictedTraffic}

                            </h2>

                        </div>


                        <div className="prediction-metric">

                            <h6>Historical Data</h6>

                            <h2>

                                {result.historicalPeriods}

                            </h2>

                            <p>{result.unit}</p>

                        </div>


                        <div className="prediction-metric">

                            <h6>Forecast Period</h6>

                            <h2>

                                {result.forecastPeriods}

                            </h2>

                            <p>{result.unit}</p>

                        </div>

                    </div>


                    {/* Prediction Chart */}

                    <div className="prediction-card">

                        <h3>

                            {config.label} Results

                        </h3>

                        <p className="text-muted">

                            Website: {result.websiteName}

                            {" | "}

                            Model: {result.model}

                            {" | UTC"}

                        </p>

                        <div className="prediction-chart">

                            <Line
                                data={chartData}
                                options={chartOptions}
                            />

                        </div>

                    </div>


                    {/* Model Evaluation */}

                    <div className="prediction-card">

                        <h3>Model Evaluation</h3>

                        <div className="evaluation-grid">

                            <div className="evaluation-item">

                                <h6>MAE</h6>

                                <h2>

                                    {result.evaluation?.mae}

                                </h2>

                                <p>
                                    Mean Absolute Error
                                </p>

                            </div>


                            <div className="evaluation-item">

                                <h6>RMSE</h6>

                                <h2>

                                    {result.evaluation?.rmse}

                                </h2>

                                <p>
                                    Root Mean Squared Error
                                </p>

                            </div>


                            <div className="evaluation-item">

                                <h6>R² Score</h6>

                                <h2>

                                    {result.evaluation?.r2
                                        ?? "N/A"}

                                </h2>

                                <p>
                                    Coefficient of Determination
                                </p>

                            </div>

                        </div>


                        <p className="text-muted mt-3">

                            Training Samples:{" "}

                            {result.evaluation?.trainingSamples}

                            {" | "}

                            Testing Samples:{" "}

                            {result.evaluation?.testingSamples}

                        </p>

                    </div>


                    {/* Actual vs Predicted Chart */}

                    <div className="prediction-card">

                        <h3>Model Testing Results</h3>

                        <div className="prediction-chart">

                            <Line
                                data={evaluationChart}
                                options={chartOptions}
                            />

                        </div>

                    </div>


                    {/* Future Forecast Table */}

                    <div className="prediction-card">

                        <h3>Future Traffic Forecast</h3>

                        <div className="table-responsive">

                            <table className="prediction-table">

                                <thead>

                                    <tr>

                                        <th>S.No</th>

                                        <th>

                                            {config.unit} (UTC)

                                        </th>

                                        <th>
                                            Predicted Page Views
                                        </th>

                                    </tr>

                                </thead>

                                <tbody>

                                    {predictions.map(

                                        (item, index) => (

                                            <tr key={item.date}>

                                                <td>

                                                    {index + 1}

                                                </td>

                                                <td>

                                                    {item.date}

                                                </td>

                                                <td>

                                                    {item.predictedPageViews}

                                                </td>

                                            </tr>

                                        )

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