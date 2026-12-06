
from flask import Flask, jsonify
from flask_cors import CORS
from flask_jwt_extended import JWTManager
from dotenv import load_dotenv
from datetime import timedelta
from pymongo import MongoClient

import os

load_dotenv()

from routes.auth import auth
from routes.website_routes import init_website_routes


app = Flask(__name__)


# CORS Configuration
CORS(
    app,
    origins=["http://localhost:5173"],
    supports_credentials=True
)


# JWT Configuration
app.config["JWT_SECRET_KEY"] = os.getenv("JWT_SECRET_KEY")

app.config["JWT_TOKEN_LOCATION"] = ["cookies"]

app.config["JWT_COOKIE_SECURE"] = False

app.config["JWT_COOKIE_SAMESITE"] = "Lax"

app.config["JWT_COOKIE_CSRF_PROTECT"] = True

app.config["JWT_ACCESS_TOKEN_EXPIRES"] = timedelta(days=1)


# Initialize JWT
jwt = JWTManager(app)


# MongoDB Connection
client = MongoClient(os.getenv("MONGO_URI"))

db = client[os.getenv("DB_NAME", "intelliweb")]


# Register Authentication Routes
app.register_blueprint(auth, url_prefix="/api")


# Register Website Routes
app.register_blueprint(init_website_routes(db))


# Home Route
@app.route("/", methods=["GET"])
def home():

    return jsonify({
        "message": "IntelliWeb Analytics Backend is running"
    }), 200


# Run Flask Server
if __name__ == "__main__":

    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )
