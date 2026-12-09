
from flask import Blueprint, request, jsonify, current_app
from database import users
from werkzeug.security import generate_password_hash
from werkzeug.security import check_password_hash
from pymongo.errors import DuplicateKeyError
from datetime import datetime, timedelta, timezone
from bson import ObjectId
from functools import wraps
import jwt
import re
import secrets
import hmac

auth_bp = Blueprint("auth", __name__)

COOKIE_NAME = "access_token"
CSRF_COOKIE_NAME = "csrf_token"


# JWT authentication decorator
def token_required(f):

    @wraps(f)
    def decorated(*args, **kwargs):

        auth_header = request.headers.get(
            "Authorization", ""
        )

        # Support Bearer token authentication
        if auth_header.startswith("Bearer "):

            token = auth_header.split(" ", 1)[1]
            cookie_auth = False

        else:

            # Support cookie authentication
            token = request.cookies.get(COOKIE_NAME)
            cookie_auth = True

        if not token:

            return jsonify({
                "message": "Token is missing"
            }), 401

        try:

            payload = jwt.decode(
                token,
                current_app.config["JWT_SECRET_KEY"],
                algorithms=["HS256"]
            )

            user_id = payload.get("user_id")

            if not isinstance(user_id, str) or \
               not ObjectId.is_valid(user_id):

                return jsonify({
                    "message": "Invalid user ID"
                }), 401

            current_user = users.find_one({
                "_id": ObjectId(user_id)
            })

            if not current_user:

                return jsonify({
                    "message": "User not found"
                }), 401

            # CSRF protection for cookie-based writes
            if cookie_auth and request.method in [
                "POST", "PUT", "PATCH", "DELETE"
            ]:

                csrf_header = request.headers.get(
                    "X-CSRF-Token", ""
                )

                csrf_token = payload.get("csrf", "")

                if not csrf_header or not csrf_token or \
                   not hmac.compare_digest(
                       csrf_header.encode("utf-8"),
                       csrf_token.encode("utf-8")
                   ):

                    return jsonify({
                        "message": "Invalid CSRF token"
                    }), 403

        except jwt.ExpiredSignatureError:

            return jsonify({
                "message": "Token has expired"
            }), 401

        except jwt.InvalidTokenError:

            return jsonify({
                "message": "Invalid token"
            }), 401

        return f(current_user, *args, **kwargs)

    return decorated


# Convert user document into JSON
def user_details(user):

    return {
        "id": str(user["_id"]),
        "_id": str(user["_id"]),
        "name": user.get("name", ""),
        "username": user.get("username", ""),
        "email": user.get("email", "")
    }


# User signup
@auth_bp.route("/signup", methods=["POST"])
def signup():

    data = request.get_json(silent=True)

    if not isinstance(data, dict):

        return jsonify({
            "message": "Invalid request"
        }), 400

    fields = ["name", "username", "email", "password"]

    if any(
        not isinstance(data.get(field), str)
        for field in fields
    ):

        return jsonify({
            "message": "All fields are required"
        }), 400

    name = data["name"].strip()
    username = data["username"].strip()
    email = data["email"].strip().lower()
    password = data["password"]

    if not all([name, username, email, password]):

        return jsonify({
            "message": "All fields are required"
        }), 400

    if not re.fullmatch(
        r"[^@\s]+@[^@\s]+\.[^@\s]+", email
    ):

        return jsonify({
            "message": "Invalid email address"
        }), 400

    if len(password) < 6:

        return jsonify({
            "message": "Password must contain at least 6 characters"
        }), 400

    if users.find_one({"email": email}):

        return jsonify({
            "message": "Email already registered"
        }), 409

    if users.find_one({"username": username}):

        return jsonify({
            "message": "Username already exists"
        }), 409

    hashed_password = generate_password_hash(password)

    user = {
        "name": name,
        "username": username,
        "email": email,
        "password": hashed_password,
        "createdAt": datetime.now(timezone.utc)
    }

    try:

        result = users.insert_one(user)

    except DuplicateKeyError:

        return jsonify({
            "message": "Email or username already exists"
        }), 409

    return jsonify({
        "message": "Registration successful",
        "userId": str(result.inserted_id)
    }), 201


# User login
@auth_bp.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True)

    if not isinstance(data, dict):

        return jsonify({
            "message": "Invalid request"
        }), 400

    email = data.get("email", "")
    password = data.get("password", "")

    if not isinstance(email, str) or \
       not isinstance(password, str):

        return jsonify({
            "message": "Invalid credentials"
        }), 400

    email = email.strip().lower()

    if not email or not password:

        return jsonify({
            "message": "Email and password are required"
        }), 400

    user = users.find_one({
        "email": email
    })

    if not user:

        return jsonify({
            "message": "Invalid email or password"
        }), 401

    if not check_password_hash(
        user["password"], password
    ):

        return jsonify({
            "message": "Invalid email or password"
        }), 401

    # Generate CSRF token
    csrf_token = secrets.token_urlsafe(32)

    # Generate JWT token
    token = jwt.encode({

        "user_id": str(user["_id"]),

        "csrf": csrf_token,

        "iat": datetime.now(timezone.utc),

        "exp": datetime.now(timezone.utc)
               + timedelta(days=1)

    },
        current_app.config["JWT_SECRET_KEY"],
        algorithm="HS256"
    )

    # Prepare login response
    response = jsonify({

        "message": "Login successful",

        "success": True,

        "csrfToken": csrf_token,

        "user": user_details(user)
    })

    # Store JWT in HTTP-only cookie
    response.set_cookie(

        COOKIE_NAME,

        token,

        httponly=True,

        secure=current_app.config.get(
            "COOKIE_SECURE", False
        ),

        samesite="Lax",

        max_age=86400,

        path="/"
    )

    # Store CSRF token in readable cookie
    response.set_cookie(

        CSRF_COOKIE_NAME,

        csrf_token,

        httponly=False,

        secure=current_app.config.get(
            "COOKIE_SECURE", False
        ),

        samesite="Lax",

        max_age=86400,

        path="/"
    )

    return response, 200


# Get logged-in user details
@auth_bp.route("/me", methods=["GET"])
@token_required
def get_user(current_user):

    details = user_details(current_user)

    return jsonify({

        "success": True,

        "id": details["id"],

        "_id": details["_id"],

        "name": details["name"],

        "username": details["username"],

        "email": details["email"],

        "user": details

    }), 200


# User logout
@auth_bp.route("/logout", methods=["POST"])
@token_required
def logout(current_user):

    response = jsonify({

        "message": "Logout successful",

        "success": True
    })

    response.delete_cookie(
        COOKIE_NAME,
        path="/"
    )

    response.delete_cookie(
        CSRF_COOKIE_NAME,
        path="/"
    )

    return response, 200
