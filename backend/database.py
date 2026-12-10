import os

from dotenv import load_dotenv

from pymongo import (
    MongoClient,
    ASCENDING,
    DESCENDING
)


# ==========================================
# Load environment variables
# ==========================================

load_dotenv()


MONGO_URI = os.getenv("MONGO_URI")

DB_NAME = os.getenv(
    "DB_NAME",
    "intelliweb"
)


if not MONGO_URI:

    raise ValueError(
        "MONGO_URI is missing in .env file"
    )


# ==========================================
# MongoDB connection
# ==========================================

client = MongoClient(

    MONGO_URI,

    serverSelectionTimeoutMS=5000,

    tz_aware=True

)


# Verify MongoDB connection

try:

    client.admin.command("ping")

    print("MongoDB connected successfully")

except Exception as e:

    print("MongoDB connection failed:", e)

    raise


# ==========================================
# Select database
# ==========================================

db = client[DB_NAME]

print("Database:", DB_NAME)


# ==========================================
# Phase 1: User Authentication
# ==========================================

users = db["users"]


# Unique email index

users.create_index(

    "email",

    unique=True

)


# Unique username index

users.create_index(

    "username",

    unique=True

)


# ==========================================
# Phase 2: Website Registration
# ==========================================

websites = db["websites"]


# Prevent duplicate website registration
# for the same user

websites.create_index(

    [

        ("userId", ASCENDING),

        ("websiteUrl", ASCENDING)

    ],

    unique=True

)


# ==========================================
# Phase 3 and 4: Traffic Data Collection
# ==========================================

traffic = db["traffic"]


# Retrieve website traffic by timestamp

traffic.create_index(

    [

        ("websiteId", ASCENDING),

        ("timestamp", DESCENDING)

    ]

)


# Retrieve unique visitors

traffic.create_index(

    [

        ("websiteId", ASCENDING),

        ("visitorId", ASCENDING)

    ]

)


# Retrieve visitor sessions

traffic.create_index(

    [

        ("websiteId", ASCENDING),

        ("sessionId", ASCENDING)

    ]

)


# ==========================================
# Phase 7: Anomaly Detection
# ==========================================

anomalies = db["anomalies"]


# Prevent duplicate anomaly records

anomalies.create_index(

    [

        ("websiteId", ASCENDING),

        ("detectionType", ASCENDING),

        ("periodStart", ASCENDING)

    ],

    unique=True

)


# Retrieve resolved and unresolved anomalies

anomalies.create_index(

    [

        ("websiteId", ASCENDING),

        ("status", ASCENDING)

    ]

)


# ==========================================
# Phase 8: Alerts and Notifications
# ==========================================

alerts = db["alerts"]


# Prevent duplicate alerts for the same anomaly

alerts.create_index(

    [

        ("websiteId", ASCENDING),

        ("detectionType", ASCENDING),

        ("periodStart", ASCENDING)

    ],

    unique=True

)


# Retrieve all alerts belonging to a user

alerts.create_index(

    [

        ("userId", ASCENDING),

        ("createdAt", DESCENDING)

    ]

)


# Retrieve unread alerts

alerts.create_index(

    [

        ("userId", ASCENDING),

        ("isRead", ASCENDING),

        ("createdAt", DESCENDING)

    ]

)


# Retrieve website-specific alerts

alerts.create_index(

    [

        ("websiteId", ASCENDING),

        ("createdAt", DESCENDING)

    ]

)


# Retrieve pending or failed email notifications

alerts.create_index(

    [

        ("emailStatus", ASCENDING),

        ("createdAt", ASCENDING)

    ]

)


# ==========================================
# Phase 8: Alert Settings
# ==========================================

alertSettings = db["alertSettings"]


# Only one settings document per website

alertSettings.create_index(

    "websiteId",

    unique=True

)


# Retrieve alert settings belonging to a user

alertSettings.create_index(

    "userId"

)


# Retrieve websites with monitoring enabled

alertSettings.create_index(

    [

        ("monitoringEnabled", ASCENDING),

        ("detectionType", ASCENDING)

    ]

)


print("All database collections initialized")

print("Database indexes created successfully")