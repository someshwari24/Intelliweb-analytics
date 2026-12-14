import os
import secrets
import socket
import ipaddress
import ssl
import urllib3

from flask import Blueprint, request, jsonify, current_app
from bson import ObjectId
from datetime import datetime, timezone
from bs4 import BeautifulSoup
from urllib.parse import urlparse, urljoin
from pymongo.errors import DuplicateKeyError

from database import websites, traffic
from routes.auth import token_required


website_bp = Blueprint("website", __name__)


# ==========================================
# GET BACKEND URL
# ==========================================

def get_backend_url():
    return (
        os.getenv("BACKEND_URL")
        or os.getenv("RENDER_EXTERNAL_URL")
        or "http://localhost:5000"
    ).rstrip("/")


# ==========================================
# NORMALIZE WEBSITE URL
# ==========================================

def normalize_url(url):

    url = url.strip()

    if not url.startswith(("http://", "https://")):
        url = "https://" + url

    return url.rstrip("/")


# ==========================================
# VALIDATE WEBSITE URL
# ==========================================

def is_valid_url(url):

    try:

        parsed = urlparse(url)

        return (
            parsed.scheme == "https"
            and parsed.port in (None, 443)
            and bool(parsed.hostname)
            and not parsed.username
            and not parsed.password
            and not parsed.fragment
        )

    except ValueError:

        return False


# ==========================================
# SECURELY FETCH WEBSITE HTML
# ==========================================

def fetch_public_html(url):

    if not is_valid_url(url):
        raise ValueError("Only public HTTPS URLs are supported")

    parsed = urlparse(url)

    host = parsed.hostname.encode("idna").decode("ascii")

    addresses = socket.getaddrinfo(
        host,
        443,
        type=socket.SOCK_STREAM
    )

    ips = [entry[4][0] for entry in addresses]

    if not ips or any(
        not ipaddress.ip_address(ip).is_global
        or ipaddress.ip_address(ip).is_multicast
        for ip in ips
    ):
        raise ValueError(
            "Website must resolve to a public address"
        )

    pool = urllib3.HTTPSConnectionPool(
        ips[0],
        port=443,
        server_hostname=host,
        assert_hostname=host,
        ssl_context=ssl.create_default_context(),
        timeout=urllib3.Timeout(
            connect=5,
            read=5
        ),
        retries=False
    )

    response = None

    try:

        path = parsed.path or "/"

        if parsed.query:
            path += "?" + parsed.query

        response = pool.urlopen(
            "GET",
            path,
            redirect=False,
            preload_content=False,
            headers={
                "Host": host,
                "User-Agent": "IntelliWeb-Verification",
                "Accept-Encoding": "identity"
            }
        )

        if response.status != 200:
            raise ValueError(
                "Website must return HTTP 200 without redirects"
            )

        if response.headers.get(
            "Content-Encoding", "identity"
        ).lower() != "identity":

            raise ValueError(
                "Unsupported response encoding"
            )

        body = response.read(
            2 * 1024 * 1024 + 1,
            decode_content=False
        )

        if len(body) > 2 * 1024 * 1024:

            raise ValueError(
                "Website HTML exceeds 2 MB"
            )

        return body

    finally:

        if response is not None:
            response.close()

        pool.close()


# ==========================================
# GENERATE TRACKING SCRIPT
# ==========================================

def generate_tracking_script(
    website_id,
    verification_token
):

    backend_url = get_backend_url()

    return (
        f'<script src="{backend_url}/tracker.js" '
        f'data-website-id="{website_id}" '
        f'data-verification-token="{verification_token}" '
        f'defer></script>'
    )


# ==========================================
# SERIALIZE WEBSITE
# ==========================================

def serialize_website(website):

    website_id = str(website["_id"])

    token = website.get("verificationToken", "")

    created_at = website.get("createdAt")
    verified_at = website.get("verifiedAt")

    return {

        "_id": website_id,

        "userId": str(
            website.get("userId", "")
        ),

        "websiteName": website.get(
            "websiteName", ""
        ),

        "websiteUrl": website.get(
            "websiteUrl", ""
        ),

        "category": website.get(
            "category", ""
        ),

        "verificationToken": token,

        "isVerified": website.get(
            "isVerified", False
        ),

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
# FIND OWNED WEBSITE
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
# 1. GENERATE TRACKING CODE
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
                "message": "Enter a valid HTTPS website URL"
            }), 400

        user_id = str(current_user["_id"])

        # Check whether website already exists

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

            # Resume pending registration

            if not existing_website.get(
                "isVerified", False
            ):

                return jsonify({

                    "message": "Resume pending verification",

                    "website": serialize_website(
                        existing_website
                    )

                }), 200

            return jsonify({
                "message": "Website already registered"
            }), 409

        # Generate unique verification token

        verification_token = secrets.token_hex(24)

        # Temporarily store pending website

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

            "message": (
                "Tracking code generated successfully. "
                "Install it and verify your website."
            ),

            "website": serialize_website(
                website_data
            )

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
            "message": "Failed to generate tracking code"
        }), 500


# ==========================================
# 2. GET ONLY VERIFIED WEBSITES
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
            },

            "isVerified": True

        }).sort("createdAt", -1)

        result = [

            serialize_website(website)

            for website in website_list
        ]

        return jsonify({

            "websites": result,

            "totalWebsites": len(result),

            "verifiedWebsites": len(result),

            "unverifiedWebsites": 0

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve websites"
        )

        return jsonify({
            "message": "Failed to retrieve websites"
        }), 500


# ==========================================
# 3. GET PENDING WEBSITES
# ==========================================

@website_bp.route(
    "/api/websites/pending",
    methods=["GET"]
)
@token_required
def get_pending_websites(current_user):

    try:

        user_id = str(current_user["_id"])

        pending_websites = websites.find({

            "userId": {
                "$in": [
                    user_id,
                    ObjectId(user_id)
                ]
            },

            "isVerified": {
                "$ne": True
            }

        }).sort("createdAt", -1)

        result = [

            serialize_website(website)

            for website in pending_websites
        ]

        return jsonify({

            "websites": result,

            "totalWebsites": len(result)

        }), 200

    except Exception:

        current_app.logger.exception(
            "Failed to retrieve pending websites"
        )

        return jsonify({
            "message": "Failed to retrieve pending websites"
        }), 500


# ==========================================
# 4. GET SINGLE WEBSITE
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
# 5. VERIFY WEBSITE AND ACTIVATE IT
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

        if website.get("isVerified", False):

            return jsonify({

                "message": "Website already verified",

                "isVerified": True,

                "website": serialize_website(website)

            }), 200

        website_url = website["websiteUrl"]

        verification_token = website["verificationToken"]

        # Fetch deployed website HTML

        try:

            html = fetch_public_html(website_url)

        except (
            ValueError,
            OSError,
            urllib3.exceptions.HTTPError
        ) as error:

            current_app.logger.warning(
                "Verification fetch failed: %s",
                error
            )

            return jsonify({

                "message": (
                    "Unable to access public HTTPS website. "
                    "Check the URL and redirects."
                ),

                "isVerified": False

            }), 400

        # Parse website HTML

        soup = BeautifulSoup(
            html,
            "html.parser"
        )

        scripts = soup.find_all("script")

        expected_src = (
            get_backend_url() + "/tracker.js"
        )

        verified = False

        # Search for the generated tracking script

        for script in scripts:

            script_src = script.get(
                "src", ""
            )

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

        # Verification failed

        if not verified:

            return jsonify({

                "message": (
                    "Tracking script not found. "
                    "Install the generated tracking code "
                    "and redeploy your website."
                ),

                "isVerified": False

            }), 400

        # Verification successful

        verified_at = datetime.now(timezone.utc)

        result = websites.update_one(

            {
                "_id": ObjectId(website_id),
                "userId": website["userId"]
            },

            {
                "$set": {

                    "isVerified": True,

                    "verifiedAt": verified_at
                }
            }
        )

        if result.matched_count == 0:

            return jsonify({
                "message": "Website not found"
            }), 404

        updated_website = find_owned_website(
            current_user,
            website_id
        )

        if not updated_website:

            return jsonify({
                "message": "Website not found"
            }), 404

        return jsonify({

            "message": (
                "Website verified successfully "
                "and added to My Websites."
            ),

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
# 6. GET TRACKING SCRIPT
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
# 7. DELETE WEBSITE AND TRAFFIC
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

        websites.delete_one({

            "_id": ObjectId(website_id),

            "userId": website["userId"]
        })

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
# 8. SERVE JAVASCRIPT TRACKING FILE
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

    response.headers[
        "Access-Control-Allow-Origin"
    ] = "*"

    return response