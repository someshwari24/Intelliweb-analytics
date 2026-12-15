
import numpy as np
import pandas as pd

from sklearn.ensemble import IsolationForest

from ml.traffic_prediction import (
    CONFIG,
    train_model,
    predict_future
)


def prepare_dataset(records, kind):

    if kind not in CONFIG:
        raise ValueError("Invalid prediction type.")

    if not isinstance(records, list) or not records:
        raise ValueError("No dataset provided.")

    if len(records) > 20000:
        raise ValueError("Maximum 20,000 records allowed.")

    df = pd.DataFrame(records)

    columns = [
        "pageViews",
        "visitors",
        "sessions"
    ]

    required = ["date"] + columns

    if not all(col in df.columns for col in required):
        raise ValueError("Required columns are missing.")

    df = df[required].copy()

    df["date"] = pd.to_datetime(
        df["date"],
        utc=True,
        errors="coerce"
    )

    for col in columns:

        df[col] = pd.to_numeric(
            df[col],
            errors="coerce"
        )

    if df.isna().any().any():
        raise ValueError("Dataset contains invalid values.")

    values = df[columns].to_numpy(dtype=float)

    if (
        not np.isfinite(values).all()
        or (values < 0).any()
        or (values > 1000000000).any()
        or (values % 1 != 0).any()
    ):
        raise ValueError("Invalid traffic counts.")

    if df["date"].duplicated().any():
        raise ValueError("Duplicate timestamps found.")

    df = df.sort_values("date").reset_index(drop=True)

    if len(df) < 2:
        raise ValueError("Insufficient historical records.")

    # Determine the original dataset interval
    intervals = df["date"].diff().dropna()

    if intervals.nunique() != 1:
        raise ValueError(
            "Dataset must contain regularly spaced records."
        )

    source_interval = intervals.iloc[0]

    if source_interval not in (
        pd.Timedelta(hours=1),
        pd.Timedelta(days=1)
    ):
        raise ValueError(
            "Only regularly spaced hourly or daily "
            "datasets are supported."
        )

    if kind == "hourly" and source_interval != pd.Timedelta(hours=1):
        raise ValueError(
            "Hourly predictions require hourly data."
        )

    if source_interval == pd.Timedelta(hours=1):

        if not df["date"].eq(df["date"].dt.floor("h")).all():
            raise ValueError(
                "Hourly timestamps must start on the hour."
            )

    else:

        if not df["date"].eq(df["date"].dt.floor("D")).all():
            raise ValueError(
                "Daily timestamps must start at midnight UTC."
            )

    frequency = CONFIG[kind]["frequency"]

    grouped = df.set_index("date")[columns].resample(
        frequency
    )

    counts = grouped.size()

    aggregated = grouped.sum()

    # Keep only complete aggregation periods
    if kind == "hourly":

        expected = np.ones(len(counts), dtype=int)

    elif kind == "daily":

        expected = np.full(
            len(counts),
            24 if source_interval == pd.Timedelta(hours=1) else 1
        )

    else:

        expected = counts.index.days_in_month.to_numpy()

        if source_interval == pd.Timedelta(hours=1):
            expected = expected * 24

    complete = counts.to_numpy() == expected

    aggregated = aggregated.loc[complete]

    if aggregated.empty:
        raise ValueError("No complete traffic periods found.")

    expected_dates = pd.date_range(
        start=aggregated.index[0],
        end=aggregated.index[-1],
        freq=frequency
    )

    if not aggregated.index.equals(expected_dates):
        raise ValueError("Missing historical periods detected.")

    aggregated = aggregated.reset_index()

    minimum = CONFIG[kind]["minimum"]

    if len(aggregated) < minimum:

        raise ValueError(
            f"At least {minimum} complete "
            f"{CONFIG[kind]['unit']} are required. "
            f"Available: {len(aggregated)}."
        )

    if aggregated["pageViews"].sum() == 0:
        raise ValueError("No recorded page views.")

    return aggregated


def detect_csv_anomalies(df, kind):

    windows = {
        "hourly": 24,
        "daily": 7,
        "monthly": 3
    }

    window = windows[kind]

    data = df.copy()

    data["expected"] = (
        data["pageViews"]
        .shift(1)
        .rolling(window)
        .median()
    )

    data = data.dropna().copy()

    data["deviation"] = (
        (data["pageViews"] - data["expected"])
        / (data["expected"] + 1)
    )

    model = IsolationForest(
        n_estimators=100,
        contamination=0.05,
        random_state=42
    )

    features = data[["deviation"]].to_numpy()

    labels = model.fit_predict(features)

    scores = model.decision_function(features)

    anomalies = []

    for (_, row), label, score in zip(
        data.iterrows(),
        labels,
        scores
    ):

        actual = int(row["pageViews"])

        expected = float(row["expected"])

        deviation = float(row["deviation"])

        flagged = (
            label == -1
            and abs(actual - expected) >= 3
            and abs(deviation) >= 0.3
        )

        if not flagged:
            continue

        if abs(deviation) >= 1 or deviation <= -0.8:

            severity = "high"

        elif abs(deviation) >= 0.6:

            severity = "medium"

        else:

            severity = "low"

        anomaly_type = (
            "traffic_spike"
            if deviation > 0
            else "traffic_drop"
        )

        anomalies.append({

            "date": row["date"].isoformat(),

            "pageViews": actual,

            "expectedTraffic": round(expected, 2),

            "anomalyScore": round(float(score), 4),

            "deviation": round(deviation, 4),

            "anomalyType": anomaly_type,

            "severity": severity

        })

    evaluated = len(data)

    return {

        "model": "Isolation Forest",

        "contamination": 0.05,

        "evaluatedPeriods": evaluated,

        "normalPeriods": evaluated - len(anomalies),

        "anomalyCount": len(anomalies),

        "anomalyRate": round(
            100 * len(anomalies) / evaluated,
            2
        ) if evaluated else 0,

        "records": anomalies

    }


def generate_csv_alerts(anomalies):

    alerts = []

    for item in anomalies:

        anomaly_type = (
            "Traffic Spike"
            if item["anomalyType"] == "traffic_spike"
            else "Traffic Drop"
        )

        alerts.append({

            "date": item["date"],

            "severity": item["severity"],

            "type": item["anomalyType"],

            "message": (
                f"{anomaly_type} detected. "
                f"Actual page views: {item['pageViews']}. "
                f"Expected traffic: {item['expectedTraffic']}."
            )

        })

    return alerts


def analyze_csv_dataset(records, kind="daily"):

    df = prepare_dataset(records, kind)

    # Independent temporary prediction model
    model, evaluation, test_results = train_model(
        df,
        kind
    )

    predictions = predict_future(
        model,
        df,
        kind
    )

    historical = []

    recent = df.tail(
        CONFIG[kind]["displayHistory"]
    )

    for _, row in recent.iterrows():

        historical.append({

            "date": row["date"].strftime(
                CONFIG[kind]["format"]
            ),

            "pageViews": int(row["pageViews"])

        })

    anomaly_results = detect_csv_anomalies(
        df,
        kind
    )

    alerts = generate_csv_alerts(
        anomaly_results["records"]
    )

    total_predicted = sum(
        item["predictedPageViews"]
        for item in predictions
    )

    return {

        "success": True,

        "dataSource": "csv",

        "timezone": "UTC",

        "predictionModel": "Random Forest Regression",

        "predictionType": kind,

        "historicalPeriods": len(df),

        "forecastPeriods": len(predictions),

        "historicalTraffic": historical,

        "predictions": predictions,

        "evaluation": evaluation,

        "testResults": test_results,

        "totalPredictedTraffic": total_predicted,

        "averagePredictedTraffic": round(
            total_predicted / len(predictions),
            2
        ),

        "anomalyDetection": anomaly_results,

        "alerts": alerts

    }
