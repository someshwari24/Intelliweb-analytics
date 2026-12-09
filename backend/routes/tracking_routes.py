
from flask import Blueprint, request, jsonify
from database import websites, traffic
from bson import ObjectId
from datetime import datetime, timezone
from urllib.parse import urlparse
from hmac import compare_digest

tracking_bp = Blueprint("tracking", __name__)


def get_origin(url):

    parsed = urlparse(url)

    if parsed.scheme not in ("http", "https"):
        raise ValueError("Invalid URL scheme")

    if not parsed.hostname:
        raise ValueError("Invalid hostname")

    return (
        parsed.scheme.lower(),
        parsed.hostname.lower(),
        parsed.port or (
            443 if parsed.scheme == "https" else 80
        )
    )


@tracking_bp.route("/api/track", methods=["POST"])
def track_visitor():

    data = request.get_json(silent=True)

    if not isinstance(data, dict):
        return jsonify({
            "message": "Invalid request data"
        }), 400

    website_id = data.get("websiteId")
    token = data.get("verificationToken")

    # Validate website ID
    if (
        not isinstance(website_id, str)
        or not ObjectId.is_valid(website_id)
    ):
        return jsonify({
            "message": "Invalid website ID"
        }), 400

    # Find registered website
    website = websites.find_one({
        "_id": ObjectId(website_id)
    })

    if not website:
        return jsonify({
            "message": "Website not found"
        }), 404

    # Check website verification
    if not website.get("isVerified"):
        return jsonify({
            "message": "Website is not verified"
        }), 403

    # Validate tracking token
    saved_token = website.get("verificationToken", "")

    if (
        not isinstance(token, str)
        or not isinstance(saved_token, str)
        or not saved_token
        or not compare_digest(
            token.encode("utf-8"),
            saved_token.encode("utf-8")
        )
    ):
        return jsonify({
            "message": "Invalid verification token"
        }), 403

    # Validate website origin
    origin = request.headers.get("Origin", "")

    try:

        if (
            not origin
            or get_origin(origin) !=
               get_origin(website["websiteUrl"])
        ):
            return jsonify({
                "message": "Website origin mismatch"
            }), 403

    except (ValueError, KeyError, TypeError):

        return jsonify({
            "message": "Invalid website origin"
        }), 400

    # Validate required fields
    required_fields = [
        "visitorId",
        "sessionId",
        "page",
        "browser",
        "device"
    ]

    for field in required_fields:

        value = data.get(field)

        if (
            not isinstance(value, str)
            or not value
            or len(value) > 2048
        ):
            return jsonify({
                "message": f"Invalid {field}"
            }), 400

    # Validate page path
    if not data["page"].startswith("/"):
        return jsonify({
            "message": "Invalid page path"
        }), 400

    # Validate event type
    if data.get("eventType") != "pageview":
        return jsonify({
            "message": "Invalid event type"
        }), 400

    # Validate referrer
    referrer = data.get("referrer", "Direct")

    if (
        not isinstance(referrer, str)
        or len(referrer) > 2048
    ):
        return jsonify({
            "message": "Invalid referrer"
        }), 400

    # Validate screen dimensions
    width = data.get("screenWidth", 0)
    height = data.get("screenHeight", 0)

    if (
        type(width) is not int
        or type(height) is not int
        or not 0 <= width <= 20000
        or not 0 <= height <= 20000
    ):
        return jsonify({
            "message": "Invalid screen dimensions"
        }), 400

    # Prepare MongoDB document
    traffic_data = {

        "websiteId": ObjectId(website_id),

        "userId": website["userId"],

        "visitorId": data["visitorId"],

        "sessionId": data["sessionId"],

        "page": data["page"],

        "referrer": referrer,

        "browser": data["browser"],

        "device": data["device"],

        "screenWidth": width,

        "screenHeight": height,

        "eventType": "pageview",

        "timestamp": datetime.now(timezone.utc)
    }

    # Store traffic in MongoDB
    result = traffic.insert_one(traffic_data)

    return jsonify({

        "message": "Traffic recorded successfully",

        "eventId": str(result.inserted_id)

    }), 201
