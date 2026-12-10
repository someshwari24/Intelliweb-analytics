import pandas as pd
import numpy as np

from datetime import datetime, timezone

from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import (
    mean_absolute_error,
    mean_squared_error,
    r2_score
)

from database import traffic


# Prediction configurations
CONFIG = {

    "hourly": {
        "frequency": "h",
        "minimum": 72,
        "forecast": 24,
        "demoPeriods": 720,
        "lags": [1, 2, 24],
        "rolling": 24,
        "format": "%Y-%m-%d %H:00",
        "unit": "hours",
        "displayHistory": 48
    },

    "daily": {
        "frequency": "D",
        "minimum": 14,
        "forecast": 7,
        "demoPeriods": 90,
        "lags": [1, 2, 7],
        "rolling": 7,
        "format": "%Y-%m-%d",
        "unit": "days",
        "displayHistory": 30
    },

    "monthly": {
        "frequency": "MS",
        "minimum": 12,
        "forecast": 3,
        "demoPeriods": 36,
        "lags": [1, 2, 3],
        "rolling": 3,
        "format": "%Y-%m",
        "unit": "months",
        "displayHistory": 24
    }
}


# Get beginning of current period
def get_current_period(prediction_type):

    now = pd.Timestamp.now(tz="UTC")

    if prediction_type == "hourly":
        return now.floor("h")

    if prediction_type == "daily":
        return now.floor("D")

    return now.normalize().replace(day=1)


# Get period interval
def get_offset(prediction_type):

    if prediction_type == "hourly":
        return pd.Timedelta(hours=1)

    if prediction_type == "daily":
        return pd.Timedelta(days=1)

    return pd.DateOffset(months=1)


# Retrieve historical traffic from MongoDB
def get_historical_traffic(
    website_id,
    prediction_type
):

    config = CONFIG[prediction_type]

    current_period = get_current_period(
        prediction_type
    )

    offset = get_offset(prediction_type)

    query = {
        "websiteId": website_id,
        "eventType": "pageview",
        "timestamp": {
            "$lt": current_period.to_pydatetime()
        }
    }

    first_record = traffic.find_one(
        query,
        sort=[("timestamp", 1)]
    )

    if not first_record:
        return pd.DataFrame(
            columns=["date", "pageViews"]
        )

    first_date = pd.to_datetime(
        first_record["timestamp"],
        utc=True
    )

    # Exclude the first potentially incomplete period
    if prediction_type == "hourly":

        start_date = (
            first_date.floor("h") + offset
        )

    elif prediction_type == "daily":

        start_date = (
            first_date.floor("D") + offset
        )

    else:

        start_date = (
            first_date.normalize().replace(day=1)
            + offset
        )

    end_date = current_period - offset

    if start_date > end_date:
        return pd.DataFrame(
            columns=["date", "pageViews"]
        )

    query["timestamp"]["$gte"] = (
        start_date.to_pydatetime()
    )

    # Aggregate traffic by hour, day or month
    pipeline = [

        {
            "$match": query
        },

        {
            "$group": {

                "_id": {
                    "$dateToString": {
                        "format": config["format"],
                        "date": "$timestamp",
                        "timezone": "UTC"
                    }
                },

                "pageViews": {
                    "$sum": 1
                }
            }
        },

        {
            "$sort": {
                "_id": 1
            }
        }
    ]

    records = list(
        traffic.aggregate(pipeline)
    )

    if records:

        df = pd.DataFrame(records)

        df.rename(
            columns={"_id": "date"},
            inplace=True
        )

        df["date"] = pd.to_datetime(
            df["date"],
            format=config["format"],
            utc=True
        )

        df.set_index("date", inplace=True)

    else:

        df = pd.DataFrame(
            {"pageViews": []},
            index=pd.DatetimeIndex(
                [],
                tz="UTC"
            )
        )

    # Include periods with zero recorded traffic
    complete_dates = pd.date_range(

        start=start_date,

        end=end_date,

        freq=config["frequency"]

    )

    df = df.reindex(
        complete_dates,
        fill_value=0
    )

    df.index.name = "date"

    df.reset_index(inplace=True)

    df["pageViews"] = (
        df["pageViews"].astype(int)
    )

    return df


# Generate synthetic traffic for Demo Mode
def generate_demo_data(prediction_type):

    config = CONFIG[prediction_type]

    rng = np.random.default_rng(42)

    end_date = (
        get_current_period(prediction_type)
        - get_offset(prediction_type)
    )

    dates = pd.date_range(

        end=end_date,

        periods=config["demoPeriods"],

        freq=config["frequency"]

    )

    values = []

    for i, date in enumerate(dates):

        if prediction_type == "hourly":

            trend = 10 + i * 0.02

            peak = (
                15 if 9 <= date.hour <= 21
                else -5
            )

            weekend = (
                -4 if date.dayofweek >= 5
                else 0
            )

            noise = rng.normal(0, 3)

            value = (
                trend + peak + weekend + noise
            )

        elif prediction_type == "daily":

            trend = 100 + i * 1.5

            weekend = (
                -20 if date.dayofweek >= 5
                else 15
            )

            noise = rng.normal(0, 10)

            value = trend + weekend + noise

        else:

            trend = 2500 + i * 100

            seasonal = 400 * np.sin(
                2 * np.pi * date.month / 12
            )

            noise = rng.normal(0, 150)

            value = trend + seasonal + noise

        values.append(
            max(0, int(round(value)))
        )

    return pd.DataFrame({

        "date": dates,

        "pageViews": values

    })


# Generate model features
def build_features(
    date,
    history,
    prediction_type
):

    config = CONFIG[prediction_type]

    features = {}

    if prediction_type == "hourly":

        features["hour"] = date.hour

        features["dayOfWeek"] = (
            date.dayofweek
        )

    elif prediction_type == "daily":

        features["dayOfWeek"] = (
            date.dayofweek
        )

        features["dayOfMonth"] = date.day

        features["month"] = date.month

    else:

        features["month"] = date.month

        features["quarter"] = date.quarter

    # Previous traffic values
    for lag in config["lags"]:

        features[f"lag{lag}"] = (
            history[-lag]
        )

    # Average previous traffic
    features["rollingMean"] = float(

        np.mean(
            history[-config["rolling"]:]
        )

    )

    return features


# Prepare training dataset
def create_features(
    df,
    prediction_type
):

    config = CONFIG[prediction_type]

    minimum_lag = max(

        max(config["lags"]),

        config["rolling"]

    )

    dates = df["date"].tolist()

    values = df["pageViews"].tolist()

    rows = []

    for i in range(
        minimum_lag,
        len(df)
    ):

        features = build_features(

            dates[i],

            values[:i],

            prediction_type

        )

        features["date"] = dates[i]

        features["target"] = values[i]

        rows.append(features)

    return pd.DataFrame(rows)


# Create Random Forest model
def create_model():

    return RandomForestRegressor(

        n_estimators=100,

        max_depth=8,

        min_samples_leaf=2,

        random_state=42,

        n_jobs=-1

    )


# Predict one future period
def predict_one_period(
    model,
    date,
    history,
    prediction_type
):

    features = build_features(

        date,

        history,

        prediction_type

    )

    input_data = pd.DataFrame(
        [features]
    )

    prediction = model.predict(
        input_data
    )[0]

    return max(
        0,
        int(round(prediction))
    )


# Train and evaluate model
def train_model(
    df,
    prediction_type
):

    feature_df = create_features(
        df,
        prediction_type
    )

    X = feature_df.drop(
        columns=["date", "target"]
    )

    y = feature_df["target"]

    # Chronological 80/20 split
    split_index = int(len(X) * 0.8)

    X_train = X.iloc[:split_index]

    y_train = y.iloc[:split_index]

    y_test = y.iloc[split_index:]

    test_dates = feature_df[
        "date"
    ].iloc[split_index:]

    model = create_model()

    model.fit(
        X_train,
        y_train
    )

    # Use only traffic available before test period
    first_test_date = test_dates.iloc[0]

    history = df.loc[

        df["date"] < first_test_date,

        "pageViews"

    ].tolist()

    predictions = []

    # Recursive testing prevents future-data leakage
    for date in test_dates:

        prediction = predict_one_period(

            model,

            date,

            history,

            prediction_type

        )

        predictions.append(prediction)

        history.append(prediction)

    mae = mean_absolute_error(
        y_test,
        predictions
    )

    rmse = np.sqrt(

        mean_squared_error(
            y_test,
            predictions
        )

    )

    r2 = None

    if (
        len(y_test) >= 2
        and y_test.nunique() > 1
    ):

        r2 = round(

            float(
                r2_score(
                    y_test,
                    predictions
                )
            ),

            4

        )

    evaluation = {

        "mae": round(float(mae), 2),

        "rmse": round(float(rmse), 2),

        "r2": r2,

        "trainingSamples": len(X_train),

        "testingSamples": len(y_test)

    }

    test_results = []

    date_format = CONFIG[
        prediction_type
    ]["format"]

    for date, actual, predicted in zip(

        test_dates,

        y_test,

        predictions

    ):

        test_results.append({

            "date": date.strftime(
                date_format
            ),

            "actual": int(actual),

            "predicted": int(predicted)

        })

    # Retrain using all historical samples
    final_model = create_model()

    final_model.fit(X, y)

    return (
        final_model,
        evaluation,
        test_results
    )


# Forecast future traffic
def predict_future(
    model,
    df,
    prediction_type
):

    config = CONFIG[prediction_type]

    history = df["pageViews"].tolist()

    last_date = df["date"].iloc[-1]

    offset = get_offset(
        prediction_type
    )

    predictions = []

    for i in range(
        1,
        config["forecast"] + 1
    ):

        future_date = (
            last_date + offset * i
        )

        prediction = predict_one_period(

            model,

            future_date,

            history,

            prediction_type

        )

        predictions.append({

            "date": future_date.strftime(
                config["format"]
            ),

            "predictedPageViews": prediction

        })

        history.append(prediction)

    return predictions


# Main prediction function
def generate_prediction(
    website_id,
    prediction_type="daily",
    demo=False
):

    if prediction_type not in CONFIG:

        return {

            "success": False,

            "message": "Invalid prediction type"

        }

    config = CONFIG[prediction_type]

    if demo:

        df = generate_demo_data(
            prediction_type
        )

    else:

        df = get_historical_traffic(

            website_id,

            prediction_type

        )

    available_periods = len(df)

    required_periods = config["minimum"]

    # Validate historical data
    if available_periods < required_periods:

        return {

            "success": False,

            "message": (
                "Insufficient historical traffic data."
            ),

            "predictionType": prediction_type,

            "availablePeriods": available_periods,

            "requiredPeriods": required_periods,

            "unit": config["unit"]

        }

    if df["pageViews"].sum() == 0:

        return {

            "success": False,

            "message": (
                "No page views recorded in "
                "completed historical periods."
            )

        }

    # Train model
    model, evaluation, test_results = (
        train_model(
            df,
            prediction_type
        )
    )

    # Generate predictions
    predictions = predict_future(

        model,

        df,

        prediction_type

    )

    historical = []

    recent_data = df.tail(
        config["displayHistory"]
    )

    for _, row in recent_data.iterrows():

        historical.append({

            "date": row["date"].strftime(
                config["format"]
            ),

            "pageViews": int(
                row["pageViews"]
            )

        })

    total_predicted = sum(

        item["predictedPageViews"]

        for item in predictions

    )

    average_predicted = round(

        total_predicted / len(predictions),

        2

    )

    return {

        "success": True,

        "model": "Random Forest Regression",

        "predictionType": prediction_type,

        "dataSource": (
            "synthetic" if demo else "real"
        ),

        "timezone": "UTC",

        "unit": config["unit"],

        "historicalPeriods": available_periods,

        "forecastPeriods": config["forecast"],

        "historicalTraffic": historical,

        "predictions": predictions,

        "evaluation": evaluation,

        "testResults": test_results,

        "totalPredictedTraffic": total_predicted,

        "averagePredictedTraffic": average_predicted

    }