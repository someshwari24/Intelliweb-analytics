
from flask import Blueprint, request, jsonify, current_app
from database import websites, traffic
from datetime import datetime, timezone, timedelta
from bson import ObjectId
from functools import wraps
from urllib.parse import urlparse
from hmac import compare_digest
import jwt

traffic_bp = Blueprint("traffic", __name__)


# -----------------------------------
# JWT authentication
# -----------------------------------

def traffic_auth_required(f):

    @wraps(f)
    def decorated(*args, **kwargs):

        token = request.headers.get("Authorization", "")

        if token.startswith("Bearer "):
            token = token[7:]
        else:
            token = request.cookies.get("access_token")

        if not token:
            return jsonify({
                "message": "Authentication required"
            }), 401

        try:
            secret = (
                current_app.config.get("JWT_SECRET")
                or current_app.config.get("JWT_SECRET_KEY")
                or current_app.config.get("SECRET_KEY")
            )

            payload = jwt.decode(
                token,
                secret,
                algorithms=["HS256"]
            )

            user_id = (
                payload.get("userId")
                or payload.get("user_id")
                or payload.get("sub")
                or payload.get("id")
            )

            if not user_id or not ObjectId.is_valid(str(user_id)):
                return jsonify({
                    "message": "Invalid user identity"
                }), 401

        except jwt.ExpiredSignatureError:
            return jsonify({
                "message": "Token expired"
            }), 401

        except jwt.InvalidTokenError:
            return jsonify({
                "message": "Invalid token"
            }), 401

        return f(str(user_id), *args, **kwargs)

    return decorated


# -----------------------------------
# Website ownership validation
# -----------------------------------

def get_owned_website(user_id, website_id):

    if not ObjectId.is_valid(website_id):
        return None

    return websites.find_one({
        "_id": ObjectId(website_id),
        "userId": {
            "$in": [
                user_id,
                ObjectId(user_id)
            ]
        }
    })


# -----------------------------------
# Normalize website origin
# -----------------------------------

def get_origin(url):

    try:
        parsed = urlparse(url)

        if parsed.scheme not in ["http", "https"]:
            return None

        if not parsed.hostname:
            return None

        port = parsed.port

        if port is None:
            port = 443 if parsed.scheme == "https" else 80

        return (
            parsed.scheme.lower(),
            parsed.hostname.lower(),
            port
        )

    except (ValueError, TypeError):
        return None


# -----------------------------------
# Remove query parameters and fragment
# -----------------------------------

def clean_url(url):

    if not isinstance(url, str):
        return ""

    try:
        parsed = urlparse(url)

        if parsed.scheme not in ["http", "https"]:
            return ""

        if not parsed.hostname:
            return ""

        host = parsed.hostname

        if parsed.port:
            host += ":" + str(parsed.port)

        return (
            parsed.scheme + "://" +
            host + parsed.path
        )[:2048]

    except (ValueError, TypeError):
        return ""


# -----------------------------------
# Detect browser
# -----------------------------------

def detect_browser(user_agent):

    ua = user_agent.lower()

    if "edg/" in ua:
        return "Edge"

    elif "opr/" in ua or "opera" in ua:
        return "Opera"

    elif "chrome" in ua or "crios" in ua:
        return "Chrome"

    elif "firefox" in ua or "fxios" in ua:
        return "Firefox"

    elif "safari" in ua:
        return "Safari"

    return "Other"


# -----------------------------------
# Detect device
# -----------------------------------

def detect_device(user_agent):

    ua = user_agent.lower()

    if "ipad" in ua or "tablet" in ua:
        return "Tablet"

    elif "android" in ua and "mobile" not in ua:
        return "Tablet"

    elif "mobile" in ua or "iphone" in ua:
        return "Mobile"

    return "Desktop"


# -----------------------------------
# Detect operating system
# -----------------------------------

def detect_os(user_agent):

    ua = user_agent.lower()

    if "android" in ua:
        return "Android"

    elif "iphone" in ua or "ipad" in ua:
        return "iOS"

    elif "windows" in ua:
        return "Windows"

    elif "mac os" in ua:
        return "macOS"

    elif "linux" in ua:
        return "Linux"

    return "Other"


# ===================================
# 1. COLLECT WEBSITE TRAFFIC
# ===================================

@traffic_bp.route("/api/track", methods=["POST"])
def track_traffic():

    try:
        data = request.get_json(silent=True)

        if not isinstance(data, dict):
            return jsonify({
                "message": "Invalid JSON data"
            }), 400

        required_fields = [
            "websiteId",
            "verificationToken",
            "visitorId",
            "sessionId",
            "pageUrl"
        ]

        for field in required_fields:

            if not isinstance(data.get(field), str):
                return jsonify({
                    "message": f"Invalid or missing {field}"
                }), 400

            if not data[field].strip():
                return jsonify({
                    "message": f"{field} is required"
                }), 400

        website_id = data["websiteId"]

        if not ObjectId.is_valid(website_id):
            return jsonify({
                "message": "Invalid website ID"
            }), 400

        website = websites.find_one({
            "_id": ObjectId(website_id)
        })

        if not website:
            return jsonify({
                "message": "Website not found"
            }), 404

        if not website.get("isVerified"):
            return jsonify({
                "message": "Website is not verified"
            }), 403

        expected_token = str(
            website.get("verificationToken", "")
        )

        if not expected_token or not compare_digest(
            expected_token.encode(),
            data["verificationToken"].encode()
        ):
            return jsonify({
                "message": "Invalid tracking token"
            }), 403

        # Validate registered website origin
        registered_origin = get_origin(
            website.get("websiteUrl", "")
        )

        page_origin = get_origin(data["pageUrl"])

        request_origin = get_origin(
            request.headers.get("Origin", "")
        )

        if (
            not registered_origin
            or page_origin != registered_origin
            or request_origin != registered_origin
        ):
            return jsonify({
                "message": "Website origin mismatch"
            }), 403

        if (
            len(data["visitorId"]) > 128
            or len(data["sessionId"]) > 128
        ):
            return jsonify({
                "message": "Invalid visitor or session ID"
            }), 400

        event_type = data.get("eventType", "pageview")

        if event_type != "pageview":
            return jsonify({
                "message": "Unsupported event type"
            }), 400

        user_agent = request.headers.get(
            "User-Agent", ""
        )

        traffic_data = {
            "websiteId": ObjectId(website_id),
            "visitorId": data["visitorId"],
            "sessionId": data["sessionId"],
            "pageUrl": clean_url(data["pageUrl"]),
            "pageTitle": str(
                data.get("pageTitle", "")
            )[:200],
            "referrer": clean_url(
                data.get("referrer", "")
            ),
            "browser": detect_browser(user_agent),
            "device": detect_device(user_agent),
            "operatingSystem": detect_os(user_agent),
            "eventType": event_type,
            "timestamp": datetime.now(timezone.utc)
        }

        result = traffic.insert_one(traffic_data)

        return jsonify({
            "message": "Traffic recorded successfully",
            "trafficId": str(result.inserted_id)
        }), 201

    except Exception:

        current_app.logger.exception(
            "Traffic collection failed"
        )

        return jsonify({
            "message": "Unable to record traffic"
        }), 500


# ===================================
# 2. GET WEBSITE TRAFFIC RECORDS
# ===================================

@traffic_bp.route(
    "/api/traffic/<website_id>",
    methods=["GET"]
)
@traffic_auth_required
def get_traffic(user_id, website_id):

    website = get_owned_website(
        user_id, website_id
    )

    if not website:
        return jsonify({
            "message": "Website not found"
        }), 404

    records = traffic.find({
        "websiteId": ObjectId(website_id)
    }).sort("timestamp", -1).limit(100)

    result = []

    for record in records:

        record["_id"] = str(record["_id"])

        record["websiteId"] = str(
            record["websiteId"]
        )

        record["timestamp"] = (
            record["timestamp"]
            .replace(tzinfo=timezone.utc)
            .isoformat()
        )

        result.append(record)

    return jsonify({
        "totalReturned": len(result),
        "traffic": result
    }), 200


# ===================================
# 3. GET TRAFFIC SUMMARY
# ===================================

@traffic_bp.route(
    "/api/traffic/<website_id>/summary",
    methods=["GET"]
)
@traffic_auth_required
def traffic_summary(user_id, website_id):

    website = get_owned_website(
        user_id, website_id
    )

    if not website:
        return jsonify({
            "message": "Website not found"
        }), 404

    query = {
        "websiteId": ObjectId(website_id),
        "eventType": "pageview"
    }

    total_views = traffic.count_documents(query)

    unique_visitors = len(
        traffic.distinct("visitorId", query)
    )

    total_sessions = len(
        traffic.distinct("sessionId", query)
    )

    today = datetime.now(timezone.utc).replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0
    )

    today_views = traffic.count_documents({
        **query,
        "timestamp": {"$gte": today}
    })

    device_data = list(traffic.aggregate([
        {"$match": query},
        {
            "$group": {
                "_id": "$device",
                "count": {"$sum": 1}
            }
        },
        {"$sort": {"count": -1}}
    ]))

    browser_data = list(traffic.aggregate([
        {"$match": query},
        {
            "$group": {
                "_id": "$browser",
                "count": {"$sum": 1}
            }
        },
        {"$sort": {"count": -1}}
    ]))

    return jsonify({
        "websiteId": website_id,
        "websiteName": website.get("websiteName"),
        "totalPageViews": total_views,
        "uniqueVisitors": unique_visitors,
        "totalSessions": total_sessions,
        "todayPageViews": today_views,
        "devices": device_data,
        "browsers": browser_data
    }), 200


# ===================================
# 4. GET DAILY TRAFFIC
# ===================================

@traffic_bp.route(
    "/api/traffic/<website_id>/daily",
    methods=["GET"]
)
@traffic_auth_required
def daily_traffic(user_id, website_id):

    website = get_owned_website(
        user_id, website_id
    )

    if not website:
        return jsonify({
            "message": "Website not found"
        }), 404

    try:
        days = int(request.args.get("days", 7))

        if days < 1 or days > 365:
            raise ValueError()

    except ValueError:
        return jsonify({
            "message": "Days must be between 1 and 365"
        }), 400

    today = datetime.now(timezone.utc).replace(
        hour=0,
        minute=0,
        second=0,
        microsecond=0
    )

    start_date = today - timedelta(days=days - 1)

    pipeline = [
        {
            "$match": {
                "websiteId": ObjectId(website_id),
                "eventType": "pageview",
                "timestamp": {
                    "$gte": start_date,
                    "$lt": today + timedelta(days=1)
                }
            }
        },
        {
            "$group": {
                "_id": {
                    "$dateToString": {
                        "format": "%Y-%m-%d",
                        "date": "$timestamp",
                        "timezone": "UTC"
                    }
                },
                "pageViews": {"$sum": 1}
            }
        },
        {"$sort": {"_id": 1}}
    ]

    records = list(traffic.aggregate(pipeline))

    counts = {
        record["_id"]: record["pageViews"]
        for record in records
    }

    result = []

    for i in range(days):

        date = (
            start_date + timedelta(days=i)
        ).strftime("%Y-%m-%d")

        result.append({
            "date": date,
            "pageViews": counts.get(date, 0)
        })

    return jsonify({
        "websiteId": website_id,
        "days": days,
        "dailyTraffic": result
    }), 200
