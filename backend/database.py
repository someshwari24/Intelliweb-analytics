
import os
from pymongo import MongoClient
from dotenv import load_dotenv

load_dotenv()

client = MongoClient(
    os.getenv("MONGO_URI"),
    serverSelectionTimeoutMS=5000
)

db = client[os.getenv("DB_NAME", "intelliweb")]

users = db["users"]

# Prevent duplicate email and username
users.create_index("email", unique=True)
users.create_index("username", unique=True)
