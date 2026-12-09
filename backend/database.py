
import os

from dotenv import load_dotenv
from pymongo import MongoClient

load_dotenv()

MONGO_URI = os.getenv("MONGO_URI")
DB_NAME = os.getenv("DB_NAME", "intelliweb")

if not MONGO_URI:
    raise ValueError("MONGO_URI is missing in .env")

client = MongoClient(
    MONGO_URI,
    serverSelectionTimeoutMS=5000
)

client.admin.command("ping")

db = client[DB_NAME]

# Collections
users = db["users"]
websites = db["websites"]
traffic = db["traffic"]

# User indexes
users.create_index("email", unique=True)
users.create_index("username", unique=True)

# Traffic indexes
traffic.create_index([
    ("websiteId", 1),
    ("timestamp", -1)
])

traffic.create_index([
    ("websiteId", 1),
    ("sessionId", 1)
])

traffic.create_index([
    ("websiteId", 1),
    ("visitorId", 1)
])

print("MongoDB connected successfully")
