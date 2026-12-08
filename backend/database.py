import os

from pymongo import MongoClient
from pymongo.errors import PyMongoError
from dotenv import load_dotenv

# Load environment variables
load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")
DB_NAME = os.getenv("DB_NAME", "intelliweb")

# Validate MongoDB URI
if not MONGO_URI:
    raise ValueError("MONGO_URI is missing in the .env file")

# Establish MongoDB connection
client = MongoClient(
    MONGO_URI,
    serverSelectionTimeoutMS=5000
)

# Check database connection
try:
    client.admin.command("ping")
    print("MongoDB connected successfully")

except PyMongoError as e:
    print("MongoDB connection failed:", e)
    raise

# Select database
db = client[DB_NAME]

# Collections
users = db["users"]
websites = db["websites"]

# Prevent duplicate email and username
users.create_index("email", unique=True)
users.create_index("username", unique=True)