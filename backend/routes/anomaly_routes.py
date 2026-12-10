from datetime import datetime, timezone

from bson import ObjectId

from flask import (
    Blueprint,
    jsonify,
    request,
    current_app
)

from database import websites, anomalies

from routes.auth import token_required

from ml.anomaly_detection import detect_anomalies


# Create anomaly blueprint
anomaly_bp = Blueprint(
    "anomaly",
    __name__
)


# Check website ownership
def owned(user, site_id):

    if not ObjectId.is_valid(site_id):

        return None

    return websites.find_one({

        "_id": ObjectId(site_id),

        "userId": {
            "$in": [
                user["_id"],
                str(user["_id"])
            ]
        }

    })


# Convert MongoDB document into JSON format
def serialize(row):

    row = dict(row)

    # Convert ObjectId into string
    for key in ("_id", "websiteId"):

        row[key] = str(row[key])

    # Convert datetime into ISO format
    for key in (
        "periodStart",
        "detectedAt",
        "resolvedAt"
    ):

        if isinstance(row.get(key), datetime):

            if row[key].tzinfo is None:

                row[key] = row[key].replace(
                    tzinfo=timezone.utc
                ).isoformat()

            else:

                row[key] = row[key].isoformat()

    return row


# ==========================================
# 1. Detect anomalies
# ==========================================

@anomaly_bp.route(
    "/api/anomalies/<website_id>/detect",
    methods=["POST"]
)
@token_required
def detect(user, website_id):

    # Check website ownership
    site = owned(user, website_id)

    if not site:

        return jsonify({
            "message": "Website not found"
        }), 404

    # Check website verification
    if not site.get("isVerified"):

        return jsonify({
            "message": "Verify website first"
        }), 403

    # Retrieve request data
    data = request.get_json(silent=True)

    if not isinstance(data, dict):

        return jsonify({
            "message": "Invalid request"
        }), 400

    # Retrieve detection configuration
    kind = data.get(
        "type",
        "hourly"
    )

    demo = data.get(
        "demo",
        False
    )

    sensitivity = data.get(
        "contamination",
        0.05
    )

    # Validate detection configuration
    if (
        kind not in (
            "hourly",
            "daily",
            "monthly"
        )

        or not isinstance(demo, bool)

        or type(sensitivity) not in (
            int,
            float
        )

        or not 0.01 <= sensitivity <= 0.15
    ):

        return jsonify({
            "message": (
                "Invalid detection configuration"
            )
        }), 400

    try:

        # Execute machine learning model
        result = detect_anomalies(

            site["_id"],

            kind,

            demo,

            sensitivity

        )

        # Check model result
        if not result["success"]:

            return jsonify(result), 422

        # Save only real anomalies
        if not demo:

            for row in result["records"]:

                # Ignore normal traffic
                if not row["isAnomaly"]:

                    continue

                # Unique anomaly identification
                key = {

                    "websiteId": site["_id"],

                    "detectionType": kind,

                    "periodStart": datetime.fromisoformat(
                        row["periodStart"]
                    )

                }

                # Insert or update anomaly
                anomalies.update_one(

                    key,

                    {

                        "$setOnInsert": {

                            "status": "unresolved",

                            "detectedAt": datetime.now(
                                timezone.utc
                            )

                        },

                        "$set": {

                            k: v

                            for k, v in row.items()

                            if k != "periodStart"

                        }

                    },

                    upsert=True

                )

        # Return detection results
        return jsonify(result), 200

    except Exception:

        current_app.logger.exception(
            "Anomaly detection failed"
        )

        return jsonify({

            "message": (
                "Detection failed. "
                "Check backend terminal."
            )

        }), 500


# ==========================================
# 2. Retrieve saved anomalies
# ==========================================

@anomaly_bp.route(
    "/api/anomalies/<website_id>",
    methods=["GET"]
)
@token_required
def list_anomalies(user, website_id):

    # Check website ownership
    site = owned(user, website_id)

    if not site:

        return jsonify({
            "message": "Website not found"
        }), 404

    # Retrieve saved anomaly records
    records = anomalies.find({

        "websiteId": site["_id"]

    }).sort(

        "periodStart",
        -1

    ).limit(200)

    # Convert records into JSON
    result = [

        serialize(row)

        for row in records

    ]

    return jsonify({

        "records": result

    }), 200


# ==========================================
# 3. Retrieve anomaly summary
# ==========================================

@anomaly_bp.route(
    "/api/anomalies/<website_id>/summary",
    methods=["GET"]
)
@token_required
def summary(user, website_id):

    # Check website ownership
    site = owned(user, website_id)

    if not site:

        return jsonify({
            "message": "Website not found"
        }), 404

    query = {

        "websiteId": site["_id"]

    }

    # Total anomalies
    total = anomalies.count_documents(
        query
    )

    # Unresolved anomalies
    unresolved = anomalies.count_documents({

        **query,

        "status": "unresolved"

    })

    # Resolved anomalies
    resolved = anomalies.count_documents({

        **query,

        "status": "resolved"

    })

    return jsonify({

        "total": total,

        "unresolved": unresolved,

        "resolved": resolved

    }), 200


# ==========================================
# 4. Resolve an anomaly
# ==========================================

@anomaly_bp.route(
    "/api/anomalies/<anomaly_id>/resolve",
    methods=["PATCH"]
)
@token_required
def resolve(user, anomaly_id):

    # Validate anomaly ID
    if not ObjectId.is_valid(anomaly_id):

        return jsonify({
            "message": "Invalid anomaly ID"
        }), 400

    # Find anomaly
    row = anomalies.find_one({

        "_id": ObjectId(anomaly_id)

    })

    # Check anomaly and website ownership
    if (
        not row

        or not owned(
            user,
            str(row["websiteId"])
        )
    ):

        return jsonify({
            "message": "Anomaly not found"
        }), 404

    # Update anomaly status
    anomalies.update_one(

        {

            "_id": row["_id"],

            "websiteId": row["websiteId"],

            "status": "unresolved"

        },

        {

            "$set": {

                "status": "resolved",

                "resolvedAt": datetime.now(
                    timezone.utc
                )

            }

        }

    )

    return jsonify({

        "success": True

    }), 200