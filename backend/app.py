import os
import atexit
import logging

from flask import Flask, jsonify
from flask_cors import CORS
from dotenv import load_dotenv


# ==========================================
# Load environment variables
# ==========================================

load_dotenv()


# ==========================================
# Import Blueprints
# ==========================================

from routes.auth import auth_bp

from routes.website_routes import website_bp

from routes.traffic_routes import traffic_bp

from routes.prediction_routes import prediction_bp

from routes.anomaly_routes import anomaly_bp

from routes.alert_routes import alert_bp


# ==========================================
# Import Monitoring Service
# ==========================================

from services.monitoring_service import (
    start_scheduler,
    stop_scheduler,
    get_scheduler_status
)


# ==========================================
# Logging Configuration
# ==========================================

logging.basicConfig(

    level=logging.INFO,

    format=(
        "%(asctime)s - "
        "%(levelname)s - "
        "%(name)s - "
        "%(message)s"
    )

)

logger = logging.getLogger(__name__)


# ==========================================
# Initialize Flask Application
# ==========================================

app = Flask(__name__)


# ==========================================
# JWT Configuration
# ==========================================

JWT_SECRET = (

    os.getenv("JWT_SECRET")

    or os.getenv("JWT_SECRET_KEY")

)


if not JWT_SECRET:

    raise ValueError(
        "JWT secret is missing in .env file"
    )


app.config["JWT_SECRET"] = JWT_SECRET

app.config["JWT_SECRET_KEY"] = JWT_SECRET

app.config["SECRET_KEY"] = JWT_SECRET


# ==========================================
# Cookie Configuration
# ==========================================

app.config["COOKIE_SECURE"] = (

    os.getenv(
        "COOKIE_SECURE", "false"
    ).lower() == "true"

)


# Maximum request body size: 64 KB

app.config["MAX_CONTENT_LENGTH"] = 64 * 1024


# ==========================================
# Application Configuration
# ==========================================

FRONTEND_URL = os.getenv(

    "FRONTEND_URL",

    "http://localhost:5173"

).rstrip("/")


PORT = int(
    os.getenv("PORT", "5000")
)


DEBUG_MODE = (

    os.getenv(
        "FLASK_DEBUG", "0"
    ).lower() in ("1", "true")

)


# ==========================================
# CORS Configuration
# ==========================================

CORS(

    app,

    resources={

        # Public traffic tracking endpoint

        r"^/api/track$": {

            "origins": "*",

            "supports_credentials": False

        },


        # Authenticated API endpoints

        r"^/api/(?!track$).*": {

            "origins": [

                FRONTEND_URL,

                "http://127.0.0.1:5173"

            ],

            "supports_credentials": True

        }

    },


    allow_headers=[

        "Content-Type",

        "Authorization",

        "X-CSRF-Token"

    ],


    methods=[

        "GET",

        "POST",

        "PUT",

        "PATCH",

        "DELETE",

        "OPTIONS"

    ]

)


# ==========================================
# Register Blueprints
# ==========================================


# Phase 1: User Authentication

app.register_blueprint(

    auth_bp,

    url_prefix="/api"

)


# Phase 2: Website Registration

app.register_blueprint(
    website_bp
)


# Phase 3, 4 and 5: Traffic Analytics

app.register_blueprint(
    traffic_bp
)


# Phase 6: Traffic Prediction

app.register_blueprint(
    prediction_bp
)


# Phase 7: Anomaly Detection

app.register_blueprint(
    anomaly_bp
)


# Phase 8: Automated Alerts

app.register_blueprint(
    alert_bp
)


# ==========================================
# Home Route
# ==========================================

@app.route("/", methods=["GET"])
def home():

    return jsonify({

        "message": (
            "IntelliWeb Analytics API is running"
        ),

        "version": "1.0.0",

        "phase": 8

    }), 200


# ==========================================
# Health Check Route
# ==========================================

@app.route("/api/health", methods=["GET"])
def health():

    return jsonify({

        "status": "success",

        "message": "Backend is running",

        "phase": 8

    }), 200


# ==========================================
# Handle Request Size Errors
# ==========================================

@app.errorhandler(413)
def request_too_large(error):

    return jsonify({

        "success": False,

        "message": "Request size is too large."

    }), 413


# ==========================================
# Initialize Background Scheduler
# ==========================================

def initialize_scheduler():

    try:

        background_scheduler = start_scheduler()


        if background_scheduler is not None:

            # Stop scheduler when Python exits

            atexit.register(
                stop_scheduler
            )


            logger.info(
                "Phase 8 scheduler initialized successfully."
            )


            return True


        logger.info(
            "Automated monitoring scheduler is disabled."
        )


        return False


    except Exception:

        logger.exception(
            "Unable to initialize background scheduler."
        )

        raise


# ==========================================
# Start Flask Application
# ==========================================

if __name__ == "__main__":


    # Prevent duplicate scheduler execution
    # caused by Flask's debug reloader

    if (

        not DEBUG_MODE

        or os.environ.get(
            "WERKZEUG_RUN_MAIN"
        ) == "true"

    ):

        initialize_scheduler()


    logger.info(
        "Starting IntelliWeb Analytics Backend"
    )

    logger.info(
        "Frontend URL: %s",
        FRONTEND_URL
    )

    logger.info(
        "Backend Port: %s",
        PORT
    )


    try:

        app.run(

            host="127.0.0.1",

            port=PORT,

            debug=DEBUG_MODE,

            use_reloader=DEBUG_MODE

        )


    finally:

        stop_scheduler()