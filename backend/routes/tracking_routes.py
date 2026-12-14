from flask import Blueprint, request, jsonify, current_app
from database import websites, traffic
from datetime import datetime, timezone, timedelta
from bson import ObjectId
from functools import wraps
from urllib.parse import urlparse
from hmac import compare_digest
import jwt


traffic_bp = Blueprint("traffic", __name__)


# ==========================================
# 1. JWT AUTHENTICATION
# ==========================================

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


# ==========================================
# 2. VERIFIED WEBSITE OWNERSHIP VALIDATION
# ==========================================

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
        },

        "isVerified": True

    })


# ==========================================
# 3. NORMALIZE WEBSITE ORIGIN
# ==========================================

def get_origin(url):

    if not isinstance(url, str):
        return None

    try:

        parsed = urlparse(url)

        if parsed.scheme not in ["http", "https"]:
            return None

        if not parsed.hostname:
            return None

        if parsed.username or parsed.password:
            return None

        port = parsed.port

        if port is None:

            port = (
                443 if parsed.scheme == "https"
                else 80
            )

        return (
            parsed.scheme.lower(),
            parsed.hostname.lower(),
            port
        )

    except (ValueError, TypeError):

        return None


# ==========================================
# 4. CLEAN WEBSITE URL
# ==========================================

def clean_url(url):

    if not isinstance(url, str):
        return ""

    try:

        parsed = urlparse(url)

        if parsed.scheme not in ["http", "https"]:
            return ""

        if not parsed.hostname:
            return ""

        if parsed.username or parsed.password:
            return ""

        host = parsed.hostname

        if ":" in host:
            host = "[" + host + "]"

        if parsed.port:
            host += ":" + str(parsed.port)

        return (
            parsed.scheme + "://" +
            host + parsed.path
        )[:2048]

    except (ValueError, TypeError):

        return ""


# ==========================================
# 5. DETECT BROWSER
# ==========================================

def detect_browser(user_agent):

    ua = user_agent.lower()

    if (
        "edg/" in ua
        or "edga/" in ua
        or "edgios/" in ua
    ):
        return "Edge"

    elif "opr/" in ua or "opera" in ua:
        return "Opera"

    elif "samsungbrowser" in ua:
        return "Samsung Internet"

    elif "chrome" in ua or "crios" in ua:
        return "Chrome"

    elif "firefox" in ua or "fxios" in ua:
        return "Firefox"

    elif "safari" in ua:
        return "Safari"

    return "Other"


# ==========================================
# 6. DETECT DEVICE
# ==========================================

def detect_device(user_agent):

    ua = user_agent.lower()

    if "ipad" in ua or "tablet" in ua:
        return "Tablet"

    elif "android" in ua and "mobile" not in ua:
        return "Tablet"

    elif (
        "mobile" in ua
        or "iphone" in ua
        or "ipod" in ua
    ):
        return "Mobile"

    return "Desktop"


# ==========================================
# 7. DETECT OPERATING SYSTEM
# ==========================================

def detect_os(user_agent):

    ua = user_agent.lower()

    if "android" in ua:
        return "Android"

    elif (
        "iphone" in ua
        or "ipad" in ua
        or "ipod" in ua
    ):
        return "iOS"

    elif "windows" in ua:
        return "Windows"

    elif "cros" in ua:
        return "ChromeOS"

    elif "mac os" in ua:
        return "macOS"

    elif "linux" in ua:
        return "Linux"

    return "Other"


# ==========================================
# 8. TRACKING ERROR RESPONSE
# ==========================================

def tracking_error(message, status):

    current_app.logger.warning(
        "Tracking rejected | Status: %s | Reason: %s",
        status,
        message
    )

    return jsonify({
        "success": False,
        "message": message
    }), status


# ==========================================
# 9. SERIALIZE TRAFFIC RECORD
# ==========================================

def serialize_traffic(record):

    record["_id"] = str(record["_id"])

    record["websiteId"] = str(
        record["websiteId"]
    )

    timestamp = record.get("timestamp")

    if isinstance(timestamp, datetime):

        if timestamp.tzinfo is None:

            timestamp = timestamp.replace(
                tzinfo=timezone.utc
            )

        record["timestamp"] = (
            timestamp.astimezone(timezone.utc)
            .isoformat()
        )

    return record


# ==========================================
# 10. COLLECT WEBSITE TRAFFIC
# ==========================================

@traffic_bp.route("/api/track", methods=["POST"])
def track_traffic():

    current_app.logger.info(
        "Tracking request received | Origin: %s",
        request.headers.get("Origin", "Missing")
    )

    try:

        data = request.get_json(silent=True)

        if not isinstance(data, dict):

            return tracking_error(
                "Invalid JSON data",
                400
            )

        # Required tracking fields

        required_fields = [
            "websiteId",
            "verificationToken",
            "visitorId",
            "sessionId",
            "pageUrl"
        ]

        for field in required_fields:

            if not isinstance(data.get(field), str):

                return tracking_error(
                    f"Invalid or missing {field}",
                    400
                )

            if not data[field].strip():

                return tracking_error(
                    f"{field} is required",
                    400
                )

        # Extract tracking details

        website_id = data["websiteId"]

        visitor_id = data["visitorId"]

        session_id = data["sessionId"]

        verification_token = data["verificationToken"]

        page_url = data["pageUrl"]

        # Validate input lengths

        if (
            len(visitor_id) > 128
            or len(session_id) > 128
            or len(verification_token) > 512
            or len(page_url) > 4096
        ):

            return tracking_error(
                "Tracking field length exceeded",
                400
            )

        # Validate website ID

        if not ObjectId.is_valid(website_id):

            return tracking_error(
                "Invalid website ID",
                400
            )

        current_app.logger.info(
            "Processing tracking request | Website: %s",
            website_id
        )

        # Find registered website

        website = websites.find_one({

            "_id": ObjectId(website_id)

        })

        if not website:

            return tracking_error(
                "Website not found",
                404
            )

        # Allow tracking only after verification

        if website.get("isVerified") is not True:

            return tracking_error(
                "Website verification is pending. "
                "Please verify your website first.",
                403
            )

        # Validate tracking token

        expected_token = str(
            website.get("verificationToken", "")
        )

        if not expected_token or not compare_digest(
            expected_token.encode(),
            verification_token.encode()
        ):

            return tracking_error(
                "Invalid tracking token",
                403
            )

        # Validate website origin

        registered_origin = get_origin(
            website.get("websiteUrl", "")
        )

        page_origin = get_origin(page_url)

        request_origin = get_origin(
            request.headers.get("Origin", "")
        )

        if (
            not registered_origin
            or page_origin != registered_origin
            or request_origin != registered_origin
        ):

            current_app.logger.warning(
                "Origin mismatch | Registered: %s | "
                "Page: %s | Request: %s",
                registered_origin,
                page_origin,
                request_origin
            )

            return tracking_error(
                "Website origin mismatch",
                403
            )

        # Validate page URL

        cleaned_page_url = clean_url(page_url)

        if not cleaned_page_url:

            return tracking_error(
                "Invalid page URL",
                400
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

        # Extract browser information

        user_agent = request.headers.get(
            "User-Agent",
            ""
        )

        browser = detect_browser(user_agent)

        device = detect_device(user_agent)

        operating_system = detect_os(user_agent)

        page_title = data.get("pageTitle", "")

        if not isinstance(page_title, str):
            page_title = ""

        # Prepare MongoDB document

        traffic_data = {

            "websiteId": ObjectId(website_id),

            "visitorId": visitor_id,

            "sessionId": session_id,

            "pageUrl": cleaned_page_url,

            "pageTitle": page_title[:200],

            "referrer": clean_url(
                data.get("referrer", "")
            ),

            "browser": browser,

            "device": device,

            "operatingSystem": operating_system,

            "eventType": event_type,

            "timestamp": datetime.now(timezone.utc)

        }

        # Insert traffic into MongoDB

        result = traffic.insert_one(
            traffic_data
        )

        current_app.logger.info(
            "Traffic recorded successfully | "
            "Website: %s | Device: %s | "
            "Browser: %s | OS: %s",
            website_id,
            device,
            browser,
            operating_system
        )

        return jsonify({

            "success": True,

            "message": "Traffic recorded successfully",

            "trafficId": str(result.inserted_id)

        }), 201

    except Exception:

        current_app.logger.exception(
            "Traffic collection failed"
        )

        return jsonify({

            "success": False,

            "message": "Unable to record traffic"

        }), 500


# ==========================================
# 11. GET WEBSITE TRAFFIC RECORDS
# ==========================================

@traffic_bp.route(
    "/api/traffic/<website_id>",
    methods=["GET"]
)
@traffic_auth_required
def get_traffic(user_id, website_id):

    try:

        website = get_owned_website(
            user_id,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Verified website not found"
            }), 404

        # Pagination

        try:

            page = int(
                request.args.get("page", 1)
            )

            limit = int(
                request.args.get("limit", 100)
            )

            if page < 1 or page > 100000:
                raise ValueError()

            if limit < 1 or limit > 100:
                raise ValueError()

        except ValueError:

            return jsonify({
                "message": "Invalid pagination values"
            }), 400

        query = {

            "websiteId": ObjectId(website_id),

            "eventType": "pageview"

        }

        total = traffic.count_documents(query)

        records = (
            traffic.find(query)
            .sort("timestamp", -1)
            .skip((page - 1) * limit)
            .limit(limit)
        )

        result = [

            serialize_traffic(record)

            for record in records

        ]

        return jsonify({

            "success": True,

            "websiteId": website_id,

            "page": page,

            "limit": limit,

            "total": total,

            "totalReturned": len(result),

            "records": result,

            "traffic": result

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve traffic records"
        )

        return jsonify({
            "message": "Unable to retrieve traffic"
        }), 500


# ==========================================
# 12. GROUP TRAFFIC STATISTICS
# ==========================================

def group_traffic(query, field):

    return list(traffic.aggregate([

        {
            "$match": query
        },

        {
            "$group": {

                "_id": "$" + field,

                "count": {
                    "$sum": 1
                }

            }
        },

        {
            "$sort": {
                "count": -1
            }
        }

    ]))


# ==========================================
# 13. GET TRAFFIC SUMMARY
# ==========================================

@traffic_bp.route(
    "/api/traffic/<website_id>/summary",
    methods=["GET"]
)
@traffic_auth_required
def traffic_summary(user_id, website_id):

    try:

        website = get_owned_website(
            user_id,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Verified website not found"
            }), 404

        query = {

            "websiteId": ObjectId(website_id),

            "eventType": "pageview"

        }

        # Total page views

        total_views = traffic.count_documents(
            query
        )

        # Unique visitors

        unique_visitors = len(

            traffic.distinct(
                "visitorId",
                query
            )

        )

        # Total sessions

        total_sessions = len(

            traffic.distinct(
                "sessionId",
                query
            )

        )

        # Today's page views (UTC)

        today = datetime.now(
            timezone.utc
        ).replace(

            hour=0,
            minute=0,
            second=0,
            microsecond=0

        )

        today_views = traffic.count_documents({

            **query,

            "timestamp": {

                "$gte": today,

                "$lt": today + timedelta(days=1)

            }

        })

        # Device statistics

        device_data = group_traffic(
            query,
            "device"
        )

        # Browser statistics

        browser_data = group_traffic(
            query,
            "browser"
        )

        # Operating system statistics

        os_data = group_traffic(
            query,
            "operatingSystem"
        )

        # Top 10 visited pages

        top_pages = list(traffic.aggregate([

            {
                "$match": query
            },

            {
                "$group": {

                    "_id": "$pageUrl",

                    "count": {
                        "$sum": 1
                    }

                }
            },

            {
                "$sort": {
                    "count": -1
                }
            },

            {
                "$limit": 10
            }

        ]))

        current_app.logger.info(
            "Traffic summary | Website: %s | "
            "Visitors: %s | Views: %s | Sessions: %s",
            website_id,
            unique_visitors,
            total_views,
            total_sessions
        )

        return jsonify({

            "success": True,

            "websiteId": website_id,

            "websiteName": website.get("websiteName"),

            "totalPageViews": total_views,

            "uniqueVisitors": unique_visitors,

            "totalSessions": total_sessions,

            "todayPageViews": today_views,

            "devices": device_data,

            "browsers": browser_data,

            "operatingSystems": os_data,

            "topPages": top_pages

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to calculate traffic summary"
        )

        return jsonify({
            "message": "Unable to calculate traffic summary"
        }), 500


# ==========================================
# 14. GET DAILY TRAFFIC
# ==========================================

@traffic_bp.route(
    "/api/traffic/<website_id>/daily",
    methods=["GET"]
)
@traffic_auth_required
def daily_traffic(user_id, website_id):

    try:

        website = get_owned_website(
            user_id,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Verified website not found"
            }), 404

        try:

            days = int(
                request.args.get("days", 7)
            )

            if days < 1 or days > 365:
                raise ValueError()

        except ValueError:

            return jsonify({
                "message": "Days must be between 1 and 365"
            }), 400

        today = datetime.now(
            timezone.utc
        ).replace(

            hour=0,
            minute=0,
            second=0,
            microsecond=0

        )

        start_date = today - timedelta(
            days=days - 1
        )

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

                    "pageViews": {
                        "$sum": 1
                    },

                    "visitorIds": {
                        "$addToSet": "$visitorId"
                    }

                }
            },

            {
                "$project": {

                    "pageViews": 1,

                    "uniqueVisitors": {
                        "$size": "$visitorIds"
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

        counts = {

            record["_id"]: record

            for record in records

        }

        result = []

        # Fill missing dates with zero traffic

        for i in range(days):

            date = (

                start_date + timedelta(days=i)

            ).strftime("%Y-%m-%d")

            record = counts.get(date, {})

            result.append({

                "date": date,

                "pageViews": record.get(
                    "pageViews", 0
                ),

                "uniqueVisitors": record.get(
                    "uniqueVisitors", 0
                )

            })

        return jsonify({

            "success": True,

            "websiteId": website_id,

            "days": days,

            "timezone": "UTC",

            "dailyTraffic": result

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve daily traffic"
        )

        return jsonify({
            "message": "Unable to retrieve daily traffic"
        }), 500