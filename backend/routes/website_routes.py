from flask import (
    Blueprint,
    request,
    jsonify,
    current_app
)

from routes.auth import token_required

from bson import ObjectId
from pymongo.errors import DuplicateKeyError
from datetime import datetime, timezone
from urllib.parse import urlsplit
from bs4 import BeautifulSoup
from flask import send_from_directory

import secrets
import socket
import ipaddress
import urllib3
import certifi
import os


# Validate website URL
def validate_url(url):

    parsed = urlsplit(url)

    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
        or parsed.fragment
    ):
        raise ValueError(
            "Enter a valid HTTPS website URL"
        )

    return parsed


# Fetch website HTML safely
def fetch_website(url):

    parsed = validate_url(url)
    host = parsed.hostname

    addresses = socket.getaddrinfo(
        host,
        443,
        type=socket.SOCK_STREAM
    )

    ips = {
        address[4][0]
        for address in addresses
    }

    # Prevent access to private and local IP addresses
    if not ips or any(
        not ipaddress.ip_address(ip).is_global
        or ipaddress.ip_address(ip).is_multicast
        for ip in ips
    ):
        raise ValueError(
            "Only public websites are allowed"
        )

    ip = sorted(ips)[0]

    pool = urllib3.HTTPSConnectionPool(
        ip,
        port=443,
        server_hostname=host,
        assert_hostname=host,
        cert_reqs="CERT_REQUIRED",
        ca_certs=certifi.where()
    )

    path = parsed.path or "/"

    if parsed.query:
        path += "?" + parsed.query

    response = None

    try:

        response = pool.request(
            "GET",
            path,
            headers={
                "Host": host,
                "Accept-Encoding": "identity"
            },
            timeout=urllib3.Timeout(
                connect=5,
                read=5
            ),
            redirect=False,
            retries=False,
            preload_content=False
        )

        if response.status != 200:

            raise ValueError(
                "Website must return HTTP 200 "
                "without redirects"
            )

        html = response.read(
            2000001,
            decode_content=False
        )

        if len(html) > 2000000:

            raise ValueError(
                "Website HTML is too large"
            )

        return html

    finally:

        if response is not None:
            response.close()

        pool.close()


# Initialize website routes
def init_website_routes(db):

    website_bp = Blueprint(
        "websites",
        __name__
    )

    websites = db["websites"]

    backend_url = os.getenv(
        "BACKEND_URL",
        "http://localhost:5000"
    ).rstrip("/")

    # Prevent duplicate website registration
    websites.create_index(
        [
            ("userId", 1),
            ("websiteUrl", 1)
        ],
        unique=True
    )


    # Convert MongoDB document to JSON
    def serialize(website):

        website = dict(website)

        website["_id"] = str(website["_id"])

        for field in ["createdAt", "verifiedAt"]:

            value = website.get(field)

            if isinstance(value, datetime):

                if value.tzinfo is None:
                    value = value.replace(
                        tzinfo=timezone.utc
                    )

                website[field] = value.isoformat()

        return website


    # API 1: Register Website
    @website_bp.route(
        "/api/websites/register",
        methods=["POST"]
    )
    @token_required
    def register_website(current_user):

        user_id = str(current_user["_id"])

        data = request.get_json(silent=True)

        if not isinstance(data, dict):

            return jsonify({
                "message": "Invalid request data"
            }), 400

        name = data.get("websiteName", "")
        url = data.get("websiteUrl", "")
        category = data.get("category", "Other")

        if not all(
            isinstance(value, str)
            for value in (name, url, category)
        ):

            return jsonify({
                "message": "Invalid input"
            }), 400

        name = name.strip()
        url = url.strip()
        category = category.strip()

        # Required fields
        if not name or not url:

            return jsonify({
                "message": "Name and URL are required"
            }), 400

        # Input length validation
        if len(name) > 100 or len(url) > 2048:

            return jsonify({
                "message": "Input is too long"
            }), 400

        # Validate category
        allowed_categories = [
            "Other",
            "E-Commerce",
            "Education",
            "Business",
            "Blog",
            "Portfolio"
        ]

        if category not in allowed_categories:

            return jsonify({
                "message": "Invalid category"
            }), 400

        # Validate website URL
        try:

            validate_url(url)

        except ValueError as e:

            return jsonify({
                "message": str(e)
            }), 400

        # Check duplicate website
        existing = websites.find_one({
            "userId": user_id,
            "websiteUrl": url
        })

        if existing:

            return jsonify({
                "message": "Website already registered"
            }), 409

        # Generate unique verification token
        token = secrets.token_urlsafe(32)

        # Create website document
        website = {
            "userId": user_id,
            "websiteName": name,
            "websiteUrl": url,
            "category": category,
            "verificationToken": token,
            "isVerified": False,
            "createdAt": datetime.now(timezone.utc),
            "verifiedAt": None
        }

        try:

            result = websites.insert_one(website)

        except DuplicateKeyError:

            return jsonify({
                "message": "Website already registered"
            }), 409

        return jsonify({
            "message": "Website registered successfully",
            "websiteId": str(result.inserted_id),
            "verificationToken": token
        }), 201


    # API 2: Get Registered Websites
    @website_bp.route(
        "/api/websites",
        methods=["GET"]
    )
    @token_required
    def get_websites(current_user):

        user_id = str(current_user["_id"])

        result = websites.find({
            "userId": user_id
        }).sort("createdAt", -1)

        return jsonify([
            serialize(website)
            for website in result
        ]), 200


    # API 3: Verify Website Ownership
    @website_bp.route(
        "/api/websites/<website_id>/verify",
        methods=["POST"]
    )
    @token_required
    def verify_website(current_user, website_id):

        user_id = str(current_user["_id"])

        # Validate website ID
        if not ObjectId.is_valid(website_id):

            return jsonify({
                "message": "Invalid website ID"
            }), 400

        # Find website belonging to current user
        website = websites.find_one({
            "_id": ObjectId(website_id),
            "userId": user_id
        })

        if not website:

            return jsonify({
                "message": "Website not found"
            }), 404

        # Fetch and verify website HTML
        try:

            html = fetch_website(
                website["websiteUrl"]
            )

            soup = BeautifulSoup(
                html,
                "html.parser"
            )

            script = soup.find(
                "script",
                attrs={
                    "src": f"{backend_url}/tracker.js",

                    "data-website-id":
                        str(website["_id"]),

                    "data-verification-token":
                        website["verificationToken"]
                }
            )

            if script is None:

                return jsonify({
                    "message":
                        "Verification script not found. "
                        "Install the script and try again."
                }), 400

        except ValueError as e:

            return jsonify({
                "message": str(e)
            }), 400

        except Exception:

            current_app.logger.exception(
                "Website verification failed"
            )

            return jsonify({
                "message":
                    "Unable to access website. "
                    "Check the URL and try again."
            }), 400

        # Update verification status
        result = websites.update_one(
            {
                "_id": ObjectId(website_id),
                "userId": user_id
            },
            {
                "$set": {
                    "isVerified": True,
                    "verifiedAt":
                        datetime.now(timezone.utc)
                }
            }
        )

        if result.matched_count == 0:

            return jsonify({
                "message": "Website not found"
            }), 404

        return jsonify({
            "message": "Website verified successfully"
        }), 200


    # API 4: Delete Website
    @website_bp.route(
        "/api/websites/<website_id>",
        methods=["DELETE"]
    )
    @token_required
    def delete_website(current_user, website_id):

        user_id = str(current_user["_id"])

        if not ObjectId.is_valid(website_id):

            return jsonify({
                "message": "Invalid website ID"
            }), 400

        result = websites.delete_one({
            "_id": ObjectId(website_id),
            "userId": user_id
        })

        if result.deleted_count == 0:

            return jsonify({
                "message": "Website not found"
            }), 404

        return jsonify({
            "message": "Website deleted successfully"
        }), 200


    # API 5: Provide Tracking Script
    @website_bp.route(
        "/tracker.js",
        methods=["GET"]
    )
    def tracker():
        return send_from_directory(
            current_app.static_folder,
            "tracker.js",
            mimetype="application/javascript"
        )

    return website_bp
