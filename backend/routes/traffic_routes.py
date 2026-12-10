from flask import Blueprint, request, jsonify, current_app
from database import websites, traffic
from routes.auth import token_required
from bson import ObjectId
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit, urlunsplit
from hmac import compare_digest
from pymongo.errors import PyMongoError


traffic_bp = Blueprint("traffic", __name__)


# ==================================================
# HELPER FUNCTIONS
# ==================================================

# Extract website origin
def origin(url):

    if not isinstance(url, str):
        return None

    try:
        p = urlsplit(url)

        if (
            p.scheme not in ("http", "https")
            or not p.hostname
            or p.username
            or p.password
        ):
            return None

        return (
            p.scheme,
            p.hostname.lower(),
            p.port or (443 if p.scheme == "https" else 80)
        )

    except (ValueError, TypeError):
        return None


# Remove query parameters and fragments
def clean_url(url):

    p = urlsplit(url)

    return urlunsplit((
        p.scheme,
        p.netloc,
        p.path,
        "",
        ""
    ))


# Convert MongoDB document into JSON
def serialize(record):

    result = dict(record)

    for key in ("_id", "websiteId"):
        if key in result:
            result[key] = str(result[key])

    stamp = result.get("timestamp")

    if isinstance(stamp, datetime):

        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=timezone.utc)

        result["timestamp"] = stamp.astimezone(
            timezone.utc
        ).isoformat()

    return result


# Validate website ownership
def owned_website(user, website_id):

    if not ObjectId.is_valid(website_id):
        return None

    return websites.find_one({

        "_id": ObjectId(website_id),

        "userId": {
            "$in": [
                user["_id"],
                str(user["_id"])
            ]
        }

    })


# Detect browser, device and operating system
def agent_details(ua):

    u = ua.lower()

    browser = (
        "Edge" if "edg/" in u or "edga/" in u
        else "Opera" if "opr/" in u
        else "Firefox" if "firefox" in u or "fxios" in u
        else "Chrome" if "chrome" in u or "crios" in u
        else "Safari" if "safari" in u
        else "Other"
    )

    os = (
        "Android" if "android" in u
        else "iOS" if "iphone" in u or "ipad" in u
        else "Windows" if "windows" in u
        else "macOS" if "macintosh" in u
        else "Linux" if "linux" in u
        else "Other"
    )

    device = (
        "Tablet"
        if (
            "ipad" in u
            or "tablet" in u
            or ("android" in u and "mobile" not in u)
        )
        else "Mobile"
        if "mobile" in u or "iphone" in u
        else "Desktop"
    )

    return browser, device, os


# Return tracking error and log the reason
def tracking_error(message, status_code):

    current_app.logger.warning(
        "Tracking rejected: %s | Status: %s",
        message,
        status_code
    )

    return jsonify({
        "success": False,
        "message": message
    }), status_code


# ==================================================
# 1. RECORD WEBSITE TRAFFIC
# ==================================================

@traffic_bp.route("/api/track", methods=["POST"])
def track():

    current_app.logger.info(
        "========== TRACKING REQUEST RECEIVED =========="
    )

    try:

        data = request.get_json(silent=True)

        current_app.logger.info(
            "Request origin: %s",
            request.headers.get("Origin")
        )

        # Validate JSON
        if not isinstance(data, dict):

            return tracking_error(
                "Invalid JSON tracking data",
                400
            )

        required = (
            "websiteId",
            "verificationToken",
            "visitorId",
            "sessionId",
            "pageUrl"
        )

        # Identify missing fields
        missing_fields = [

            key for key in required

            if (
                not isinstance(data.get(key), str)
                or not data[key].strip()
            )

        ]

        if missing_fields:

            return tracking_error(
                "Missing or invalid tracking fields: "
                + ", ".join(missing_fields),
                400
            )

        # Validate website ID
        if not ObjectId.is_valid(data["websiteId"]):

            return tracking_error(
                "Invalid website ID",
                400
            )

        # Validate field lengths
        if (
            len(data["visitorId"]) > 128
            or len(data["sessionId"]) > 128
            or len(data["verificationToken"]) > 512
            or len(data["pageUrl"]) > 4096
        ):

            return tracking_error(
                "Tracking fields exceed allowed length",
                400
            )

        current_app.logger.info(
            "Website ID: %s",
            data["websiteId"]
        )

        current_app.logger.info(
            "Page origin: %s",
            origin(data["pageUrl"])
        )

        # Retrieve website from MongoDB
        site = websites.find_one({

            "_id": ObjectId(data["websiteId"])

        })

        if not site:

            return tracking_error(
                "Website not found",
                403
            )

        current_app.logger.info(
            "Website found: %s",
            site.get("websiteName")
        )

        # Check website verification
        if not site.get("isVerified"):

            return tracking_error(
                "Website is not verified",
                403
            )

        current_app.logger.info(
            "Website verification successful"
        )

        # Validate verification token
        token = site.get("verificationToken")

        if (
            not isinstance(token, str)
            or not compare_digest(
                token.encode(),
                data["verificationToken"].encode()
            )
        ):

            return tracking_error(
                "Invalid tracking token",
                403
            )

        current_app.logger.info(
            "Tracking token validated"
        )

        # Validate website origin
        expected_origin = origin(
            site.get("websiteUrl", "")
        )

        page_origin = origin(
            data["pageUrl"]
        )

        request_origin = origin(
            request.headers.get("Origin", "")
        )

        current_app.logger.info(
            "Expected origin: %s",
            expected_origin
        )

        current_app.logger.info(
            "Page origin: %s",
            page_origin
        )

        current_app.logger.info(
            "Request origin: %s",
            request_origin
        )

        if not expected_origin:

            return tracking_error(
                "Registered website URL is invalid",
                403
            )

        if page_origin != expected_origin:

            return tracking_error(
                "Page URL origin does not match registered website",
                403
            )

        if request_origin != expected_origin:

            return tracking_error(
                "Request origin does not match registered website",
                403
            )

        current_app.logger.info(
            "Website origin validated"
        )

        # Validate event type
        event_type = data.get(
            "eventType",
            "pageview"
        )

        if event_type != "pageview":

            return tracking_error(
                "Unsupported event type",
                400
            )

        # Detect browser, device and operating system
        browser, device, operating_system = agent_details(

            request.headers.get("User-Agent", "")

        )

        referrer = data.get("referrer", "")
        title = data.get("pageTitle", "")

        # Create traffic document
        traffic_document = {

            "websiteId": site["_id"],

            "visitorId": data["visitorId"],

            "sessionId": data["sessionId"],

            "pageUrl": clean_url(data["pageUrl"]),

            "pageTitle": (
                title[:500]
                if isinstance(title, str)
                else ""
            ),

            "referrer": (
                clean_url(referrer)[:2048]
                if isinstance(referrer, str)
                and origin(referrer)
                else ""
            ),

            "browser": browser,

            "device": device,

            "operatingSystem": operating_system,

            "eventType": "pageview",

            "timestamp": datetime.now(timezone.utc)

        }

        current_app.logger.info(
            "Validation successful. Storing traffic..."
        )

        # Insert traffic into MongoDB
        result = traffic.insert_one(
            traffic_document
        )

        current_app.logger.info(
            "Traffic stored successfully. Record ID: %s",
            result.inserted_id
        )

        current_app.logger.info(
            "=============================================="
        )

        return jsonify({

            "success": True,

            "message": "Traffic recorded successfully",

            "trafficId": str(result.inserted_id)

        }), 201

    except PyMongoError:

        current_app.logger.exception(
            "MongoDB error while recording traffic"
        )

        return jsonify({

            "success": False,

            "message": "Database error while recording traffic"

        }), 500

    except Exception:

        current_app.logger.exception(
            "Unexpected error while recording traffic"
        )

        return jsonify({

            "success": False,

            "message": "Unable to record website traffic"

        }), 500


# ==================================================
# 2. GET RECENT TRAFFIC RECORDS
# ==================================================

@traffic_bp.route(
    "/api/traffic/<website_id>",
    methods=["GET"]
)
@token_required
def get_traffic(current_user, website_id):

    try:

        # Validate website ownership
        site = owned_website(
            current_user,
            website_id
        )

        if not site:

            return jsonify(
                message="Website not found"
            ), 404

        # Pagination
        page = request.args.get(
            "page",
            1,
            type=int
        )

        limit = request.args.get(
            "limit",
            20,
            type=int
        )

        if (
            not 1 <= page <= 100000
            or not 1 <= limit <= 100
        ):

            return jsonify(
                message="Invalid pagination"
            ), 400

        query = {

            "websiteId": site["_id"],

            "eventType": "pageview"

        }

        # Retrieve latest traffic records
        records = traffic.find(query).sort(

            "timestamp", -1

        ).skip(

            (page - 1) * limit

        ).limit(limit)

        return jsonify(

            records=[
                serialize(record)
                for record in records
            ],

            page=page,

            limit=limit,

            total=traffic.count_documents(query)

        )

    except Exception:

        current_app.logger.exception(
            "Error retrieving traffic records"
        )

        return jsonify(
            message="Unable to retrieve traffic records"
        ), 500


# ==================================================
# 3. AGGREGATION HELPER FUNCTIONS
# ==================================================

# Count records grouped by a particular field
def counts(query, field, limit=20):

    return list(

        traffic.aggregate([

            {
                "$match": query
            },

            {
                "$group": {

                    "_id": {
                        "$ifNull": [
                            "$" + field,
                            "Unknown"
                        ]
                    },

                    "count": {
                        "$sum": 1
                    }

                }
            },

            {
                "$sort": {
                    "count": -1,
                    "_id": 1
                }
            },

            {
                "$limit": limit
            }

        ])

    )


# Count unique values
def distinct_count(query, field):

    result = list(

        traffic.aggregate([

            {
                "$match": query
            },

            {
                "$group": {
                    "_id": "$" + field
                }
            },

            {
                "$count": "count"
            }

        ])

    )

    return result[0]["count"] if result else 0


# ==================================================
# 4. GET TRAFFIC SUMMARY
# ==================================================

@traffic_bp.route(
    "/api/traffic/<website_id>/summary",
    methods=["GET"]
)
@token_required
def summary(current_user, website_id):

    try:

        # Validate website ownership
        site = owned_website(
            current_user,
            website_id
        )

        if not site:

            return jsonify(
                message="Website not found"
            ), 404

        query = {

            "websiteId": site["_id"],

            "eventType": "pageview"

        }

        # Today's starting time in UTC
        today = datetime.now(
            timezone.utc
        ).replace(

            hour=0,
            minute=0,
            second=0,
            microsecond=0

        )

        return jsonify(

            # Total page views
            totalPageViews=traffic.count_documents(
                query
            ),

            # Unique visitors
            uniqueVisitors=distinct_count(
                query,
                "visitorId"
            ),

            # Total sessions
            totalSessions=distinct_count(
                query,
                "sessionId"
            ),

            # Today's page views
            todayPageViews=traffic.count_documents({

                **query,

                "timestamp": {

                    "$gte": today,

                    "$lt": today + timedelta(days=1)

                }

            }),

            # Browser analytics
            browsers=counts(
                query,
                "browser"
            ),

            # Device analytics
            devices=counts(
                query,
                "device"
            ),

            # Operating system analytics
            operatingSystems=counts(
                query,
                "operatingSystem"
            ),

            # Top 10 visited pages
            topPages=counts(
                query,
                "pageUrl",
                10
            )

        )

    except Exception:

        current_app.logger.exception(
            "Error retrieving traffic summary"
        )

        return jsonify(
            message="Unable to retrieve traffic summary"
        ), 500


# ==================================================
# 5. GET DAILY TRAFFIC ANALYTICS
# ==================================================

@traffic_bp.route(
    "/api/traffic/<website_id>/daily",
    methods=["GET"]
)
@token_required
def daily(current_user, website_id):

    try:

        # Validate website ownership
        site = owned_website(
            current_user,
            website_id
        )

        if not site:

            return jsonify(
                message="Website not found"
            ), 404

        # Retrieve number of days
        days = request.args.get(
            "days",
            7,
            type=int
        )

        if not 1 <= days <= 365:

            return jsonify(
                message="Days must be between 1 and 365"
            ), 400

        # Today's starting time in UTC
        today = datetime.now(
            timezone.utc
        ).replace(

            hour=0,
            minute=0,
            second=0,
            microsecond=0

        )

        # Starting date
        start = today - timedelta(
            days=days - 1
        )

        # MongoDB aggregation
        rows = traffic.aggregate([

            # Filter records by website and date
            {
                "$match": {

                    "websiteId": site["_id"],

                    "eventType": "pageview",

                    "timestamp": {

                        "$gte": start,

                        "$lt": today + timedelta(days=1)

                    }

                }
            },

            # Group by date and visitor
            {
                "$group": {

                    "_id": {

                        "date": {

                            "$dateToString": {

                                "format": "%Y-%m-%d",

                                "date": "$timestamp",

                                "timezone": "UTC"

                            }

                        },

                        "visitor": "$visitorId"

                    },

                    "views": {
                        "$sum": 1
                    }

                }
            },

            # Calculate daily page views and unique visitors
            {
                "$group": {

                    "_id": "$_id.date",

                    "pageViews": {
                        "$sum": "$views"
                    },

                    "uniqueVisitors": {
                        "$sum": 1
                    }

                }
            }

        ])

        # Convert aggregation result into dictionary
        by_date = {

            row["_id"]: row

            for row in rows

        }

        result = []

        # Include dates with zero traffic
        for i in range(days):

            date = (

                start + timedelta(days=i)

            ).strftime("%Y-%m-%d")

            row = by_date.get(date, {})

            result.append({

                "date": date,

                "pageViews": row.get(
                    "pageViews",
                    0
                ),

                "uniqueVisitors": row.get(
                    "uniqueVisitors",
                    0
                )

            })

        return jsonify(

            dailyTraffic=result,

            timezone="UTC"

        )

    except Exception:

        current_app.logger.exception(
            "Error retrieving daily traffic analytics"
        )

        return jsonify(
            message="Unable to retrieve daily traffic analytics"
        ), 500