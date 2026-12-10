
import os
import secrets
import requests

from flask import (
    Blueprint,
    request,
    jsonify,
    current_app
)

from bson import ObjectId
from datetime import datetime, timezone
from bs4 import BeautifulSoup
from urllib.parse import urlparse, urljoin
from pymongo.errors import DuplicateKeyError

from database import websites, traffic
from routes.auth import token_required


website_bp = Blueprint("website", __name__)


# ==========================================
# HELPER: GET BACKEND URL
# ==========================================

def get_backend_url():
    return (
        os.getenv("BACKEND_URL")
        or os.getenv("RENDER_EXTERNAL_URL")
        or "http://localhost:5000"
    ).rstrip("/")


# ==========================================
# HELPER: VALIDATE WEBSITE URL
# ==========================================

def normalize_url(url):

    url = url.strip()

    if not url.startswith(("http://", "https://")):
        url = "https://" + url

    return url.rstrip("/")


def is_valid_url(url):

    try:

        parsed = urlparse(url)

        return (
            parsed.scheme in ["http", "https"]
            and bool(parsed.hostname)
            and not parsed.username
            and not parsed.password
            and not parsed.fragment
        )

    except ValueError:

        return False


# ==========================================
# HELPER: GENERATE TRACKING SCRIPT
# ==========================================

def generate_tracking_script(website_id, verification_token):

    backend_url = get_backend_url()

    return (
        f'<script src="{backend_url}/tracker.js" '
        f'data-website-id="{website_id}" '
        f'data-verification-token="{verification_token}" '
        f'defer></script>'
    )


# ==========================================
# HELPER: SERIALIZE WEBSITE DOCUMENT
# ==========================================

def serialize_website(website):

    website_id = str(website["_id"])

    token = website.get("verificationToken", "")

    created_at = website.get("createdAt")
    verified_at = website.get("verifiedAt")

    return {

        "_id": website_id,

        "userId": str(website.get("userId", "")),

        "websiteName": website.get("websiteName", ""),

        "websiteUrl": website.get("websiteUrl", ""),

        "category": website.get("category", ""),

        "verificationToken": token,

        "isVerified": website.get("isVerified", False),

        "createdAt": (
            created_at.isoformat()
            if isinstance(created_at, datetime)
            else created_at
        ),

        "verifiedAt": (
            verified_at.isoformat()
            if isinstance(verified_at, datetime)
            else verified_at
        ),

        "trackingScript": generate_tracking_script(
            website_id,
            token
        )
    }


# ==========================================
# HELPER: FIND OWNED WEBSITE
# ==========================================

def find_owned_website(current_user, website_id):

    if not ObjectId.is_valid(website_id):
        return None

    user_id = str(current_user["_id"])

    return websites.find_one({

        "_id": ObjectId(website_id),

        "userId": {
            "$in": [
                user_id,
                ObjectId(user_id)
            ]
        }
    })


# ==========================================
# 1. REGISTER WEBSITE
# ==========================================

@website_bp.route(
    "/api/websites/register",
    methods=["POST"]
)
@token_required
def register_website(current_user):

    try:

        data = request.get_json(silent=True)

        if not isinstance(data, dict):

            return jsonify({
                "message": "Invalid request data"
            }), 400

        website_name = data.get("websiteName", "")
        website_url = data.get("websiteUrl", "")
        category = data.get("category", "")

        if not all(
            isinstance(value, str)
            for value in [
                website_name,
                website_url,
                category
            ]
        ):

            return jsonify({
                "message": "Invalid field values"
            }), 400

        website_name = website_name.strip()
        website_url = website_url.strip()
        category = category.strip()

        if not website_name or not website_url or not category:

            return jsonify({
                "message": "All fields are required"
            }), 400

        if (
            len(website_name) > 200
            or len(website_url) > 2048
            or len(category) > 100
        ):

            return jsonify({
                "message": "Field length exceeded"
            }), 400

        website_url = normalize_url(website_url)

        if not is_valid_url(website_url):

            return jsonify({
                "message": "Invalid website URL"
            }), 400

        user_id = str(current_user["_id"])

        # Check duplicate website
        existing_website = websites.find_one({

            "userId": {
                "$in": [
                    user_id,
                    ObjectId(user_id)
                ]
            },

            "websiteUrl": website_url
        })

        if existing_website:

            return jsonify({
                "message": "Website already registered"
            }), 409

        # Generate verification token
        verification_token = secrets.token_hex(24)

        website_data = {

            "userId": user_id,

            "websiteName": website_name,

            "websiteUrl": website_url,

            "category": category,

            "verificationToken": verification_token,

            "isVerified": False,

            "createdAt": datetime.now(timezone.utc),

            "verifiedAt": None
        }

        result = websites.insert_one(website_data)

        website_data["_id"] = result.inserted_id

        return jsonify({

            "message": "Website registered successfully",

            "website": serialize_website(website_data)

        }), 201

    except DuplicateKeyError:

        return jsonify({
            "message": "Website already registered"
        }), 409

    except Exception:

        current_app.logger.exception(
            "Website registration failed"
        )

        return jsonify({
            "message": "Website registration failed"
        }), 500


# ==========================================
# 2. GET ALL REGISTERED WEBSITES
# ==========================================

@website_bp.route(
    "/api/websites",
    methods=["GET"]
)
@token_required
def get_websites(current_user):

    try:

        user_id = str(current_user["_id"])

        website_list = websites.find({

            "userId": {
                "$in": [
                    user_id,
                    ObjectId(user_id)
                ]
            }

        }).sort("createdAt", -1)

        result = [

            serialize_website(website)

            for website in website_list
        ]

        return jsonify({

            "websites": result,

            "totalWebsites": len(result),

            "verifiedWebsites": sum(
                1 for website in result
                if website["isVerified"]
            ),

            "unverifiedWebsites": sum(
                1 for website in result
                if not website["isVerified"]
            )

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve websites"
        )

        return jsonify({
            "message": "Failed to retrieve websites"
        }), 500


# ==========================================
# 3. GET SINGLE WEBSITE
# ==========================================

@website_bp.route(
    "/api/websites/<website_id>",
    methods=["GET"]
)
@token_required
def get_website(current_user, website_id):

    try:

        website = find_owned_website(
            current_user,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Website not found"
            }), 404

        return jsonify({

            "website": serialize_website(website)

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve website"
        )

        return jsonify({
            "message": "Failed to retrieve website"
        }), 500


# ==========================================
# 4. VERIFY WEBSITE
# ==========================================

@website_bp.route(
    "/api/websites/<website_id>/verify",
    methods=["POST"]
)
@token_required
def verify_website(current_user, website_id):

    try:

        website = find_owned_website(
            current_user,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Website not found"
            }), 404

        website_url = website["websiteUrl"]

        verification_token = website["verificationToken"]

        # Local development only.
        # Do not enable unrestricted server-side
        # URL fetching in production.
        if os.getenv("FLASK_DEBUG") != "1":

            return jsonify({
                "message": (
                    "URL verification requires a secure "
                    "production URL-fetching service"
                )
            }), 503

        # Fetch website HTML
        try:

            response = requests.get(

                website_url,

                timeout=10,

                allow_redirects=False,

                headers={
                    "User-Agent": "IntelliWeb-Verification"
                }
            )

        except requests.RequestException:

            return jsonify({
                "message": "Unable to access website"
            }), 400

        if response.status_code != 200:

            return jsonify({

                "message": "Unable to access website",

                "statusCode": response.status_code

            }), 400

        # Parse website HTML
        soup = BeautifulSoup(
            response.text,
            "html.parser"
        )

        scripts = soup.find_all("script")

        expected_src = (
            get_backend_url() + "/tracker.js"
        )

        verified = False

        # Check tracking script
        for script in scripts:

            script_src = script.get("src", "")

            script_website_id = script.get(
                "data-website-id", ""
            )

            script_token = script.get(
                "data-verification-token", ""
            )

            absolute_src = urljoin(
                website_url,
                script_src
            )

            if (

                absolute_src == expected_src

                and script_website_id == website_id

                and script_token == verification_token

            ):

                verified = True

                break

        if not verified:

            return jsonify({

                "message": (
                    "Tracking script not found. "
                    "Install the script and try again."
                ),

                "isVerified": False

            }), 400

        verified_at = datetime.now(timezone.utc)

        # Update verification status
        websites.update_one(

            {"_id": ObjectId(website_id)},

            {
                "$set": {

                    "isVerified": True,

                    "verifiedAt": verified_at
                }
            }
        )

        updated_website = websites.find_one({

            "_id": ObjectId(website_id)
        })

        return jsonify({

            "message": "Website verified successfully",

            "isVerified": True,

            "website": serialize_website(
                updated_website
            )

        }), 200

    except Exception:

        current_app.logger.exception(
            "Website verification failed"
        )

        return jsonify({
            "message": "Website verification failed"
        }), 500


# ==========================================
# 5. GET TRACKING SCRIPT
# ==========================================

@website_bp.route(
    "/api/websites/<website_id>/script",
    methods=["GET"]
)
@token_required
def get_tracking_script(current_user, website_id):

    try:

        website = find_owned_website(
            current_user,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Website not found"
            }), 404

        tracking_script = generate_tracking_script(

            website_id,

            website["verificationToken"]
        )

        return jsonify({

            "websiteId": website_id,

            "trackingScript": tracking_script

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to generate tracking script"
        )

        return jsonify({
            "message": "Failed to generate tracking script"
        }), 500


# ==========================================
# 6. DELETE WEBSITE AND TRAFFIC
# ==========================================

@website_bp.route(
    "/api/websites/<website_id>",
    methods=["DELETE"]
)
@token_required
def delete_website(current_user, website_id):

    try:

        website = find_owned_website(
            current_user,
            website_id
        )

        if not website:

            return jsonify({
                "message": "Website not found"
            }), 404

        # Delete registered website
        websites.delete_one({

            "_id": ObjectId(website_id)
        })

        # Delete associated traffic records
        deleted_traffic = traffic.delete_many({

            "websiteId": {
                "$in": [
                    ObjectId(website_id),
                    website_id
                ]
            }
        })

        return jsonify({

            "message": "Website deleted successfully",

            "deletedTrafficRecords":
                deleted_traffic.deleted_count

        }), 200

    except Exception:

        current_app.logger.exception(
            "Website deletion failed"
        )

        return jsonify({
            "message": "Website deletion failed"
        }), 500


# ==========================================
# 7. SERVE JAVASCRIPT TRACKING FILE
# ==========================================

@website_bp.route(
    "/tracker.js",
    methods=["GET"]
)
def serve_tracker():

    response = current_app.send_static_file(
        "tracker.js"
    )

    response.headers["Content-Type"] = (
        "application/javascript"
    )

    response.headers["Cache-Control"] = "no-cache"

    response.headers["Access-Control-Allow-Origin"] = "*"

    return response
