from flask import Blueprint, request, jsonify
from database import websites, traffic
from routes.auth import token_required
from bson import ObjectId
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit, urlunsplit
from hmac import compare_digest

traffic_bp = Blueprint("traffic", __name__)


# Extract website origin
def origin(url):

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

        result[key] = str(result[key])

    stamp = result.get("timestamp")

    if isinstance(stamp, datetime):

        if stamp.tzinfo is None:

            stamp = stamp.replace(
                tzinfo=timezone.utc
            )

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


# ==================================================
# 1. RECORD WEBSITE TRAFFIC
# ==================================================

@traffic_bp.route("/api/track", methods=["POST"])
def track():

    data = request.get_json(silent=True)

    required = (
        "websiteId",
        "verificationToken",
        "visitorId",
        "sessionId",
        "pageUrl"
    )

    # Validate required fields
    if not isinstance(data, dict) or any(

        not isinstance(data.get(k), str)
        or not data[k].strip()

        for k in required

    ):

        return jsonify(
            message="Missing or invalid tracking fields"
        ), 400

    # Validate website ID and field lengths
    if (
        not ObjectId.is_valid(data["websiteId"])
        or any(
            len(data[k]) > 128
            for k in ("visitorId", "sessionId")
        )
        or len(data["pageUrl"]) > 4096
    ):

        return jsonify(
            message="Invalid tracking fields"
        ), 400

    # Retrieve website
    site = websites.find_one({

        "_id": ObjectId(data["websiteId"])

    })

    # Check website verification
    if not site or not site.get("isVerified"):

        return jsonify(
            message="Website not found or not verified"
        ), 403

    # Validate verification token
    token = site.get("verificationToken")

    if (
        not isinstance(token, str)
        or not compare_digest(
            token.encode(),
            data["verificationToken"].encode()
        )
    ):

        return jsonify(
            message="Invalid tracking token"
        ), 403

    # Validate website origin
    expected = origin(
        site.get("websiteUrl", "")
    )

    if (
        not expected
        or origin(data["pageUrl"]) != expected
        or origin(
            request.headers.get("Origin", "")
        ) != expected
    ):

        return jsonify(
            message="Website origin mismatch"
        ), 403

    # Validate event type
    if data.get("eventType", "pageview") != "pageview":

        return jsonify(
            message="Unsupported event type"
        ), 400

    # Detect browser, device and operating system
    browser, device, os = agent_details(

        request.headers.get("User-Agent", "")

    )

    referrer = data.get("referrer", "")
    title = data.get("pageTitle", "")

    # Store traffic in MongoDB
    traffic.insert_one({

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

        "operatingSystem": os,

        "eventType": "pageview",

        "timestamp": datetime.now(timezone.utc)

    })

    return jsonify(
        message="Traffic recorded successfully"
    ), 201


# ==================================================
# 2. GET RECENT TRAFFIC RECORDS
# ==================================================

@traffic_bp.route(
    "/api/traffic/<website_id>",
    methods=["GET"]
)
@token_required
def get_traffic(current_user, website_id):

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
            serialize(r)
            for r in records
        ],

        page=page,

        limit=limit,

        total=traffic.count_documents(query)

    )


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


# ==================================================
# 5. GET DAILY TRAFFIC ANALYTICS
# ==================================================

@traffic_bp.route(
    "/api/traffic/<website_id>/daily",
    methods=["GET"]
)
@token_required
def daily(current_user, website_id):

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