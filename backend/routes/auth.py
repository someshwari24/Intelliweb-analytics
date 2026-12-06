
import re
from datetime import datetime, timezone
from database import users

from flask import Blueprint, request, jsonify
from werkzeug.security import (
    generate_password_hash,
    check_password_hash
)
from flask_jwt_extended import (
    create_access_token,
    jwt_required,
    get_jwt_identity,
    set_access_cookies,
    unset_jwt_cookies
)
from bson import ObjectId
from pymongo.errors import DuplicateKeyError

from database import users

auth = Blueprint("auth", __name__)


# User registration
@auth.route("/signup", methods=["POST"])
def signup():

    data = request.get_json(silent=True) or {}

    name = str(data.get("name", "")).strip()
    username = str(data.get("username", "")).strip().lower()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    confirm = str(data.get("confirmPassword", ""))

    if not all([name, username, email, password, confirm]):
        return jsonify({
            "message": "All fields are required"
        }), 400

    if not re.fullmatch(r"[a-zA-Z0-9_]{3,30}", username):
        return jsonify({
            "message": "Enter a valid username (3-30 characters)"
        }), 400

    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return jsonify({
            "message": "Invalid email address"
        }), 400

    if len(password) < 8 or len(password) > 128:
        return jsonify({
            "message": "Password must contain 8-128 characters"
        }), 400

    if password != confirm:
        return jsonify({
            "message": "Passwords do not match"
        }), 400

    if users.find_one({"email": email}):
        return jsonify({
            "message": "Email already registered"
        }), 409

    if users.find_one({"username": username}):
        return jsonify({
            "message": "Username already exists"
        }), 409

    user = {
        "name": name,
        "username": username,
        "email": email,
        "password": generate_password_hash(password),
        "createdAt": datetime.now(timezone.utc)
    }

    try:
        users.insert_one(user)
    except DuplicateKeyError:
        return jsonify({
            "message": "Email or username already exists"
        }), 409

    return jsonify({
        "message": "Registration successful"
    }), 201


# User login
@auth.route("/login", methods=["POST"])
def login():

    data = request.get_json(silent=True) or {}

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not email or not password:
        return jsonify({
            "message": "Email and password are required"
        }), 400

    user = users.find_one({"email": email})

    if not user or not check_password_hash(
        user["password"], password
    ):
        return jsonify({
            "message": "Invalid email or password"
        }), 401

    token = create_access_token(
        identity=str(user["_id"])
    )

    response = jsonify({
        "message": "Login successful",
        "user": {
            "id": str(user["_id"]),
            "name": user["name"],
            "username": user["username"],
            "email": user["email"]
        }
    })

    set_access_cookies(response, token)

    return response, 200


# Retrieve authenticated user
@auth.route("/me", methods=["GET"])
@jwt_required()
def get_user():

    user_id = get_jwt_identity()

    user = users.find_one({
        "_id": ObjectId(user_id)
    })

    if not user:
        return jsonify({
            "message": "User not found"
        }), 404

    return jsonify({
        "id": str(user["_id"]),
        "name": user["name"],
        "username": user["username"],
        "email": user["email"]
    }), 200


# User logout
@auth.route("/logout", methods=["POST"])
@jwt_required()
def logout():

    response = jsonify({
        "message": "Logout successful"
    })

    unset_jwt_cookies(response)

    return response, 200
