
import os

from flask import Flask, jsonify
from flask_cors import CORS
from dotenv import load_dotenv

from database import db
from routes.auth import auth_bp
from routes.website_routes import init_website_routes
from routes.tracking_routes import tracking_bp

load_dotenv()

app = Flask(__name__)


# JWT configuration
app.config["JWT_SECRET_KEY"] = (
    os.getenv("JWT_SECRET_KEY")
    or os.getenv("JWT_SECRET")
)

app.config["SECRET_KEY"] = app.config["JWT_SECRET_KEY"]

if not app.config["JWT_SECRET_KEY"]:
    raise ValueError("JWT secret is missing in .env")


# CORS configuration
CORS(
    app,
    resources={

        # External website tracking
        r"^/api/track$": {

            "origins": "*",

            "supports_credentials": False,

            "methods": ["POST", "OPTIONS"],

            "allow_headers": ["Content-Type"]
        },

        # Frontend authentication and website requests
        r"^/(?!api/track$).*": {

            "origins": [
                "http://localhost:5173",
                "http://127.0.0.1:5173"
            ],

            "supports_credentials": True,

            "allow_headers": [
                "Content-Type",
                "Authorization",
                "X-CSRF-Token"
            ],

            "methods": [
                "GET",
                "POST",
                "PUT",
                "DELETE",
                "PATCH",
                "OPTIONS"
            ]
        }
    }
)


# Phase 1: Authentication
app.register_blueprint(
    auth_bp,
    url_prefix="/api"
)


# Phase 2: Website registration and verification
website_bp = init_website_routes(db)

app.register_blueprint(website_bp)


# Phase 3: JavaScript tracking
app.register_blueprint(tracking_bp)


# Home route
@app.route("/", methods=["GET"])
def home():

    return jsonify({
        "message": "IntelliWeb Analytics Backend",
        "status": "Running"
    }), 200


# Database health check
@app.route("/api/health", methods=["GET"])
def health():

    db.command("ping")

    return jsonify({
        "status": "success",
        "database": "Connected"
    }), 200


# Start backend
if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=False,
        use_reloader=False
    )
