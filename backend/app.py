
import os
import atexit
import logging

from pathlib import Path
from dotenv import load_dotenv

load_dotenv()

from flask import (
    Flask,
    jsonify,
    send_from_directory,
    request
)

from flask_cors import CORS

# Import all blueprints
from routes.auth import auth_bp
from routes.website_routes import website_bp
from routes.traffic_routes import traffic_bp
from routes.prediction_routes import prediction_bp
from routes.anomaly_routes import anomaly_bp
from routes.alert_routes import alert_bp
# new code
from routes.csv_routes import csv_bp

# Import monitoring services
from services.monitoring_service import (
    start_scheduler,
    stop_scheduler,
    get_scheduler_status
)


# ==================================================
# 1. LOGGING CONFIGURATION
# ==================================================

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - "
           "%(name)s - %(message)s"
)

logger = logging.getLogger(__name__)


# ==================================================
# 2. ENVIRONMENT CONFIGURATION
# ==================================================

IS_RENDER = (
    os.getenv("RENDER", "false").lower() == "true"
)

DEBUG_MODE = (
    os.getenv("FLASK_DEBUG", "0").lower()
    in ("1", "true")
) and not IS_RENDER

PORT = int(os.getenv("PORT", 5000))

HOST = "0.0.0.0" if IS_RENDER else "127.0.0.1"

FRONTEND_URL = os.getenv(
    "FRONTEND_URL",
    os.getenv(
        "RENDER_EXTERNAL_URL",
        "http://localhost:5173"
    )
).rstrip("/")

BACKEND_URL = os.getenv(
    "BACKEND_URL",
    os.getenv(
        "RENDER_EXTERNAL_URL",
        "http://localhost:5000"
    )
).rstrip("/")

os.environ.setdefault("BACKEND_URL", BACKEND_URL)


# ==================================================
# 3. FRONTEND BUILD DIRECTORY
# ==================================================

BASE_DIR = Path(__file__).resolve().parent

FRONTEND_DIST = (
    BASE_DIR.parent / "frontend" / "dist"
).resolve()


# ==================================================
# 4. CREATE FLASK APPLICATION
# ==================================================

app = Flask(
    __name__,
    static_folder="static",
    static_url_path="/static"
)

app.config["DEBUG"] = DEBUG_MODE


app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

# ==================================================
# 5. JWT AND COOKIE CONFIGURATION
# ==================================================

JWT_SECRET = (
    os.getenv("JWT_SECRET")
    or os.getenv("JWT_SECRET_KEY")
)

if not JWT_SECRET:
    raise RuntimeError(
        "JWT_SECRET is missing in environment variables."
    )

app.config["JWT_SECRET"] = JWT_SECRET

app.config["JWT_SECRET_KEY"] = JWT_SECRET

app.config["SECRET_KEY"] = JWT_SECRET

app.config["COOKIE_SECURE"] = (
    IS_RENDER
    or os.getenv(
        "COOKIE_SECURE", "false"
    ).lower() in ("1", "true")
)


# ==================================================
# 6. CORS CONFIGURATION
# ==================================================

ALLOWED_ORIGINS = [FRONTEND_URL]

if not IS_RENDER:
    ALLOWED_ORIGINS.extend([
        "http://localhost:5173",
        "http://127.0.0.1:5173"
    ])

ALLOWED_ORIGINS = list(set(ALLOWED_ORIGINS))

CORS(
    app,
    resources={

        # Public website traffic tracking endpoint
        r"^/api/track$": {
            "origins": "*",
            "supports_credentials": False,
            "methods": ["POST", "OPTIONS"],
            "allow_headers": ["Content-Type"]
        },

        # Public JavaScript tracking script
        r"^/tracker\.js$": {
            "origins": "*",
            "supports_credentials": False,
            "methods": ["GET", "OPTIONS"]
        },

        # Private application APIs
        r"^/api/(?!track$).*": {
            "origins": ALLOWED_ORIGINS,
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
                "PATCH",
                "DELETE",
                "OPTIONS"
            ]
        }
    }
)


# ==================================================
# 7. REGISTER ALL BLUEPRINTS
# ==================================================

app.register_blueprint(
    auth_bp,
    url_prefix="/api"
)

app.register_blueprint(website_bp)

app.register_blueprint(traffic_bp)

app.register_blueprint(prediction_bp)

app.register_blueprint(anomaly_bp)

app.register_blueprint(alert_bp)

#new code
app.register_blueprint(csv_bp)


# ==================================================
# 8. BACKEND INFORMATION API
# ==================================================

@app.route("/api", methods=["GET"])
def api_information():

    return jsonify({
        "message": "IntelliWeb Analytics API is running",
        "version": "1.0.0",
        "phase": 8,
        "environment": (
            "production"
            if IS_RENDER
            else "development"
        )
    }), 200


# ==================================================
# 9. HEALTH CHECK API
# ==================================================

@app.route("/api/health", methods=["GET"])
def health_check():

    return jsonify({
        "status": "success",
        "message": "Backend is running",
        "phase": 8,
        "environment": (
            "production"
            if IS_RENDER
            else "development"
        ),
        "frontendBuilt": (
            FRONTEND_DIST / "index.html"
        ).is_file()
    }), 200


# ==================================================
# 10. SERVE REACT FRONTEND
# ==================================================

@app.route("/", defaults={"path": ""})
@app.route("/<path:path>")
def serve_frontend(path):

    # Do not return React HTML for unknown API routes
    if (
        path == "api"
        or path.startswith("api/")
    ):
        return jsonify({
            "success": False,
            "message": "API endpoint not found"
        }), 404

    # Protect backend static files and tracker route
    if (
        path == "static"
        or path.startswith("static/")
        or path == "tracker.js"
    ):
        return jsonify({
            "success": False,
            "message": "Resource not found"
        }), 404

    index_file = FRONTEND_DIST / "index.html"

    # Handle missing React production build
    if not index_file.is_file():

        if path == "" and not IS_RENDER:

            return jsonify({
                "message":
                    "IntelliWeb Analytics API is running",
                "version": "1.0.0",
                "phase": 8,
                "frontend":
                    "React production build not found"
            }), 200

        return jsonify({
            "success": False,
            "message": "React frontend build not found"
        }), 503

    # Serve existing frontend files
    if path:

        requested_file = (
            FRONTEND_DIST / path
        ).resolve()

        # Prevent access outside the frontend directory
        if not requested_file.is_relative_to(
            FRONTEND_DIST
        ):
            return jsonify({
                "success": False,
                "message": "Invalid resource path"
            }), 404

        if requested_file.is_file():

            return send_from_directory(
                str(FRONTEND_DIST),
                path
            )

        # Missing assets should return 404
        if (
            path.startswith("assets/")
            or Path(path).suffix
        ):
            return jsonify({
                "success": False,
                "message": "Frontend resource not found"
            }), 404

    # React Router fallback
    response = send_from_directory(
        str(FRONTEND_DIST),
        "index.html"
    )

    response.headers["Cache-Control"] = "no-cache"

    return response


# ==================================================
# 11. ERROR HANDLERS
# ==================================================

@app.errorhandler(404)
def not_found(error):

    return jsonify({
        "success": False,
        "message": "Requested resource not found"
    }), 404


@app.errorhandler(405)
def method_not_allowed(error):

    return jsonify({
        "success": False,
        "message": "HTTP method not allowed"
    }), 405


@app.errorhandler(413)
def request_too_large(error):

    return jsonify({
        "success": False,
        "message": "Request payload is too large"
    }), 413


@app.errorhandler(500)
def internal_server_error(error):

    logger.error(
        "Internal server error on %s",
        request.path
    )

    return jsonify({
        "success": False,
        "message": "Internal server error"
    }), 500



# ==================================================
# 12. AUTOMATED MONITORING SCHEDULER
# ==================================================

def initialize_scheduler():

    try:

        start_scheduler()

        atexit.register(stop_scheduler)

        status = get_scheduler_status()

        if status.get("running"):

            logger.info(
                "Phase 8 scheduler initialized successfully."
            )

        else:

            logger.info(
                "Background scheduler is disabled."
            )

    except Exception:

        logger.exception(
            "Failed to initialize monitoring scheduler."
        )

        raise


# ==================================================
# 13. STARTUP INFORMATION
# ==================================================

def log_startup_information():

    logger.info(
        "Starting IntelliWeb Analytics"
    )

    logger.info(
        "Environment: %s",
        "Production" if IS_RENDER else "Development"
    )

    logger.info(
        "Frontend URL: %s",
        FRONTEND_URL
    )

    logger.info(
        "Backend URL: %s",
        BACKEND_URL
    )

    logger.info(
        "Backend Port: %s",
        PORT
    )

    logger.info(
        "Frontend build directory: %s",
        FRONTEND_DIST
    )

    if (FRONTEND_DIST / "index.html").is_file():

        logger.info(
            "React frontend build found successfully."
        )

    else:

        logger.warning(
            "React frontend production build not found."
        )




# ==================================================
# 14. LOCAL DEVELOPMENT SERVER
# ==================================================

if __name__ == "__main__":

    # Avoid starting the scheduler twice
    # when Flask debug reloader is enabled

    if (
        not DEBUG_MODE
        or os.environ.get("WERKZEUG_RUN_MAIN") == "true"
    ):
        initialize_scheduler()

    log_startup_information()

    try:

        app.run(
            host=HOST,
            port=PORT,
            debug=DEBUG_MODE,
            use_reloader=DEBUG_MODE
        )

    finally:

        stop_scheduler()
