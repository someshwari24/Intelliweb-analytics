import numpy as np
import pandas as pd

from sklearn.ensemble import IsolationForest

from .traffic_prediction import (
    CONFIG,
    get_historical_traffic,
    generate_demo_data
)


def detect_anomalies(
    website_id,
    kind,
    demo=False,
    contamination=0.05
):

    cfg = CONFIG[kind]

    # Step 1: Retrieve historical traffic
    if demo:

        df = generate_demo_data(kind)

    else:

        df = get_historical_traffic(
            website_id,
            kind
        )

    # Limit historical data
    limits = {
        "hourly": 2160,
        "daily": 365,
        "monthly": 60
    }

    df = (
        df.tail(limits[kind])
        .copy()
        .reset_index(drop=True)
    )

    # Step 2: Validate historical data
    if len(df) < cfg["minimum"]:

        return {
            "success": False,
            "message": (
                f"Need {cfg['minimum']} "
                f"completed {cfg['unit']}; "
                f"available {len(df)}."
            )
        }

    # Step 3: Introduce synthetic anomalies
    # only in Demo Mode
    if demo:

        for i, factor in [
            (len(df) - 5, 8),
            (len(df) - 2, 0)
        ]:

            df.loc[i, "pageViews"] = int(
                df.loc[i, "pageViews"] * factor
            )

    # Check whether traffic exists
    if df["pageViews"].sum() == 0:

        return {
            "success": False,
            "message": (
                "No recorded traffic "
                "in completed periods."
            )
        }

    # Step 4: Configure rolling window
    windows = {
        "hourly": 24,
        "daily": 7,
        "monthly": 3
    }

    window = windows[kind]

    # Calculate expected traffic
    df["expected"] = (
        df["pageViews"]
        .shift(1)
        .rolling(window)
        .median()
    )

    # Remove rows without sufficient history
    df = df.dropna().copy()

    # Step 5: Calculate traffic deviation
    df["deviation"] = (
        (df["pageViews"] - df["expected"])
        / (df["expected"] + 1)
    )

    # Step 6: Prepare model input
    X = df[["deviation"]].to_numpy()

    # Step 7: Create Isolation Forest model
    model = IsolationForest(
        n_estimators=100,
        contamination=contamination,
        random_state=42
    )

    # Train model and detect anomalies
    labels = model.fit_predict(X)

    # Calculate anomaly scores
    scores = model.decision_function(X)

    records = []

    # Step 8: Process detection results
    for (_, row), label, score in zip(
        df.iterrows(),
        labels,
        scores
    ):

        actual = int(row["pageViews"])

        expected = float(row["expected"])

        deviation = float(row["deviation"])

        # Ignore insignificant traffic changes
        flagged = bool(
            label == -1
            and abs(actual - expected) >= 3
            and abs(deviation) >= 0.3
        )

        # Step 9: Classify anomaly severity
        severity = None

        if flagged:

            if (
                abs(deviation) >= 1
                or deviation <= -0.8
            ):

                severity = "high"

            elif abs(deviation) >= 0.6:

                severity = "medium"

            else:

                severity = "low"

        # Step 10: Identify anomaly type
        anomaly_type = None

        if flagged:

            if deviation > 0:

                anomaly_type = "traffic_spike"

            else:

                anomaly_type = "traffic_drop"

        # Prepare individual record
        records.append({

            "periodStart": row["date"].isoformat(),

            "pageViews": actual,

            "expectedTraffic": round(
                expected, 2
            ),

            "anomalyScore": float(score),

            "isAnomaly": flagged,

            "anomalyType": anomaly_type,

            "severity": severity

        })

    # Step 11: Calculate summary statistics
    count = sum(
        record["isAnomaly"]
        for record in records
    )

    total_periods = len(records)

    normal_periods = total_periods - count

    anomaly_rate = round(
        100 * count / total_periods,
        2
    )

    # Step 12: Return detection results
    return {

        "success": True,

        "detectionType": kind,

        "dataSource": (
            "synthetic" if demo else "real"
        ),

        "timezone": "UTC",

        "totalPeriods": total_periods,

        "normalPeriods": normal_periods,

        "anomalyCount": count,

        "anomalyRate": anomaly_rate,

        "records": records

    }