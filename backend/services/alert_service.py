import os
import logging

from datetime import datetime, timedelta, timezone

from bson import ObjectId

from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from dotenv import load_dotenv

from database import (
    users,
    websites,
    anomalies,
    alerts,
    alertSettings
)

from services.email_service import (
    send_anomaly_email,
    SMTP_ENABLED
)


# ==========================================
# Configuration
# ==========================================

load_dotenv()

logger = logging.getLogger(__name__)


EMAIL_MAX_RETRIES = int(
    os.getenv("EMAIL_MAX_RETRIES", "3")
)

EMAIL_RETRY_INTERVAL_MINUTES = int(
    os.getenv(
        "EMAIL_RETRY_INTERVAL_MINUTES",
        "15"
    )
)


# ==========================================
# Default Alert Settings
# ==========================================

DEFAULT_SETTINGS = {

    "monitoringEnabled": False,

    "detectionType": "hourly",

    "contamination": 0.05,

    "minimumSeverity": "medium",

    "spikeAlerts": True,

    "dropAlerts": True,

    "inAppEnabled": True,

    "emailEnabled": False,

    "lastCheckedAt": None,

    "lastProcessedPeriod": None

}


SEVERITY_LEVELS = {

    "low": 1,

    "medium": 2,

    "high": 3

}


# ==========================================
# Convert value to ObjectId
# ==========================================

def to_object_id(value):

    if isinstance(value, ObjectId):

        return value

    if ObjectId.is_valid(str(value)):

        return ObjectId(str(value))

    return None


# ==========================================
# Convert timestamp to UTC datetime
# ==========================================

def to_datetime(value):

    if isinstance(value, str):

        value = datetime.fromisoformat(

            value.replace("Z", "+00:00")

        )

    if not isinstance(value, datetime):

        raise ValueError("Invalid datetime value")

    if value.tzinfo is None:

        value = value.replace(
            tzinfo=timezone.utc
        )

    return value.astimezone(timezone.utc)


# ==========================================
# Serialize MongoDB document
# ==========================================

def serialize_document(document):

    if document is None:

        return None

    result = {}

    for key, value in document.items():

        if isinstance(value, ObjectId):

            result[key] = str(value)

        elif isinstance(value, datetime):

            result[key] = to_datetime(
                value
            ).isoformat()

        else:

            result[key] = value

    return result


# ==========================================
# Retrieve website owner
# ==========================================

def get_website_owner(website):

    user_id = to_object_id(
        website.get("userId")
    )

    if user_id is None:

        return None

    return users.find_one(

        {"_id": user_id},

        {
            "name": 1,
            "email": 1,
            "username": 1
        }

    )


# ==========================================
# Retrieve or create default settings
# ==========================================

def get_alert_settings(website):

    website_id = website["_id"]

    user_id = str(website["userId"])

    now = datetime.now(timezone.utc)

    defaults = {

        **DEFAULT_SETTINGS,

        "websiteId": website_id,

        "userId": user_id,

        "createdAt": now,

        "updatedAt": now

    }

    try:

        settings = alertSettings.find_one_and_update(

            {
                "websiteId": website_id
            },

            {
                "$setOnInsert": defaults
            },

            upsert=True,

            return_document=ReturnDocument.AFTER

        )

    except DuplicateKeyError:

        settings = alertSettings.find_one(

            {"websiteId": website_id}

        )

    return settings


# ==========================================
# Check whether an alert should be created
# ==========================================

def should_create_alert(
    anomaly,
    settings
):

    # Monitoring must be enabled

    if not settings.get(
        "monitoringEnabled", False
    ):

        return False


    # Only detected anomalies

    if not anomaly.get("isAnomaly", False):

        return False


    # Never create alerts from demo data

    if anomaly.get("dataSource") == "synthetic":

        return False


    # At least one notification channel
    # must be enabled

    if not (

        settings.get("inAppEnabled", True)

        or settings.get("emailEnabled", False)

    ):

        return False


    # Check anomaly type

    anomaly_type = anomaly.get(
        "anomalyType"
    )

    if anomaly_type not in (

        "traffic_spike",

        "traffic_drop"

    ):

        return False


    if (

        anomaly_type == "traffic_spike"

        and not settings.get(
            "spikeAlerts", True
        )

    ):

        return False


    if (

        anomaly_type == "traffic_drop"

        and not settings.get(
            "dropAlerts", True
        )

    ):

        return False


    # Check severity

    severity = anomaly.get(
        "severity", "low"
    )

    minimum_severity = settings.get(

        "minimumSeverity",

        "medium"

    )

    actual_level = SEVERITY_LEVELS.get(
        severity, 0
    )

    required_level = SEVERITY_LEVELS.get(
        minimum_severity, 2
    )

    if actual_level < required_level:

        return False

    return True


# ==========================================
# Generate alert title and message
# ==========================================

def generate_alert_content(anomaly):

    anomaly_type = anomaly.get(
        "anomalyType"
    )

    actual = int(
        anomaly.get("pageViews", 0)
    )

    expected = float(
        anomaly.get("expectedTraffic", 0)
    )

    if anomaly_type == "traffic_spike":

        title = "Unusual Traffic Spike Detected"

        message = (

            f"Website traffic increased from an "

            f"expected {expected:.2f} to "

            f"{actual} page views."

        )

    else:

        title = "Unexpected Traffic Drop Detected"

        message = (

            f"Website traffic decreased from an "

            f"expected {expected:.2f} to "

            f"{actual} page views."

        )

    return title, message


# ==========================================
# Create alert
# ==========================================

def create_alert(
    website,
    anomaly,
    detection_type,
    settings,
    demo=False
):

    # Never generate notifications for demo data

    if demo:

        return {

            "created": False,

            "reason": "Demo data is not allowed."

        }


    # Website must be verified

    if not website.get("isVerified", False):

        return {

            "created": False,

            "reason": "Website is not verified."

        }


    # Check notification preferences

    if not should_create_alert(
        anomaly,
        settings
    ):

        return {

            "created": False,

            "reason": "Alert preferences not satisfied."

        }


    if detection_type not in (

        "hourly",

        "daily",

        "monthly"

    ):

        return {

            "created": False,

            "reason": "Invalid detection type."

        }


    if detection_type != settings.get(
        "detectionType", "hourly"
    ):

        return {

            "created": False,

            "reason": "Detection type does not match settings."

        }


    website_id = website["_id"]

    user_id = str(website["userId"])

    now = datetime.now(timezone.utc)

    period_start = to_datetime(
        anomaly["periodStart"]
    )


    # ======================================
    # Find corresponding saved anomaly
    # ======================================

    anomaly_record = anomalies.find_one({

        "websiteId": website_id,

        "detectionType": detection_type,

        "periodStart": period_start

    })


    if anomaly_record is None:

        return {

            "created": False,

            "reason": "Anomaly must be saved first."

        }


    if anomaly_record.get("status") == "resolved":

        return {

            "created": False,

            "reason": "Anomaly is already resolved."

        }


    # ======================================
    # Generate notification content
    # ======================================

    title, message = generate_alert_content(
        anomaly
    )


    # ======================================
    # Determine notification channels
    # ======================================

    in_app_enabled = settings.get(
        "inAppEnabled", True
    )

    email_enabled = settings.get(
        "emailEnabled", False
    )

    email_status = (

        "pending"

        if email_enabled and SMTP_ENABLED

        else "disabled"

    )


    # ======================================
    # Alert document
    # ======================================

    alert_document = {

        "userId": user_id,

        "websiteId": website_id,

        "anomalyId": anomaly_record["_id"],

        "websiteName": website.get(
            "websiteName", "Website"
        ),

        "title": title,

        "message": message,

        "detectionType": detection_type,

        "anomalyType": anomaly["anomalyType"],

        "severity": anomaly["severity"],

        "pageViews": int(
            anomaly["pageViews"]
        ),

        "expectedTraffic": float(
            anomaly["expectedTraffic"]
        ),

        "anomalyScore": float(
            anomaly.get("anomalyScore", 0)
        ),

        "periodStart": period_start,

        "inAppEnabled": in_app_enabled,

        "emailEnabled": email_enabled,

        "isRead": False,

        "readAt": None,

        "emailStatus": email_status,

        "emailSentAt": None,

        "emailAttempts": 0,

        "lastEmailAttemptAt": None,

        "emailError": None,

        "createdAt": now

    }


    # ======================================
    # Prevent duplicate alerts
    # ======================================

    unique_key = {

        "websiteId": website_id,

        "detectionType": detection_type,

        "periodStart": period_start

    }


    try:

        result = alerts.update_one(

            unique_key,

            {
                "$setOnInsert": alert_document
            },

            upsert=True

        )

    except DuplicateKeyError:

        return {

            "created": False,

            "reason": "Alert already exists."

        }


    # Existing alert was found

    if result.upserted_id is None:

        return {

            "created": False,

            "reason": "Alert already exists."

        }


    alert_id = result.upserted_id


    logger.info(
        "New alert created: %s",
        alert_id
    )


    # ======================================
    # Send email if enabled
    # ======================================

    if email_status == "pending":

        try:

            deliver_alert_email(alert_id)

        except Exception:

            logger.exception(
                "Unable to process alert email."
            )


    return {

        "created": True,

        "alertId": str(alert_id),

        "alert": serialize_document(

            alerts.find_one(
                {"_id": alert_id}
            )

        )

    }


# ==========================================
# Deliver alert email
# ==========================================

def deliver_alert_email(alert_id):

    alert_id = to_object_id(alert_id)

    if alert_id is None:

        return False


    if not SMTP_ENABLED:

        return False


    now = datetime.now(timezone.utc)

    maximum_attempts = EMAIL_MAX_RETRIES + 1

    retry_before = now - timedelta(

        minutes=EMAIL_RETRY_INTERVAL_MINUTES

    )


    # ======================================
    # Atomically claim pending email
    # ======================================

    alert = alerts.find_one_and_update(

        {

            "_id": alert_id,

            "emailEnabled": True,

            "emailAttempts": {
                "$lt": maximum_attempts
            },

            "$or": [

                {
                    "emailStatus": "pending"
                },

                {

                    "emailStatus": "failed",

                    "lastEmailAttemptAt": {
                        "$lte": retry_before
                    }

                }

            ]

        },

        {

            "$set": {

                "emailStatus": "sending",

                "lastEmailAttemptAt": now

            },

            "$inc": {

                "emailAttempts": 1

            }

        },

        return_document=ReturnDocument.AFTER

    )


    # Another process may already be
    # sending this email

    if alert is None:

        return False


    # ======================================
    # Recheck website and preferences
    # ======================================

    website = websites.find_one({

        "_id": alert["websiteId"],

        "isVerified": True

    })

    settings = alertSettings.find_one({

        "websiteId": alert["websiteId"]

    })


    if (

        website is None

        or str(website.get("userId"))
            != alert["userId"]

        or settings is None

        or not settings.get(
            "monitoringEnabled", False
        )

        or not settings.get(
            "emailEnabled", False
        )

    ):

        alerts.update_one(

            {

                "_id": alert_id,

                "emailStatus": "sending"

            },

            {

                "$set": {

                    "emailStatus": "disabled",

                    "emailError": (
                        "Email preferences changed "
                        "or website unavailable."
                    )

                }

            }

        )

        return False


    # ======================================
    # Retrieve registered website owner
    # ======================================

    user = get_website_owner(website)


    if user is None:

        alerts.update_one(

            {

                "_id": alert_id,

                "emailStatus": "sending"

            },

            {

                "$set": {

                    "emailStatus": "failed",

                    "emailError": "Website owner not found."

                }

            }

        )

        return False


    # ======================================
    # Send email
    # ======================================

    try:

        result = send_anomaly_email(

            user,

            alert

        )

    except Exception:

        result = {

            "success": False,

            "status": "failed",

            "message": "Unexpected email error."

        }


    # ======================================
    # Update email delivery status
    # ======================================

    if result.get("success"):

        alerts.update_one(

            {

                "_id": alert_id,

                "emailStatus": "sending"

            },

            {

                "$set": {

                    "emailStatus": "sent",

                    "emailSentAt": result.get(

                        "sentAt",

                        datetime.now(timezone.utc)

                    ),

                    "emailError": None

                }

            }

        )

        return True


    else:

        status = (

            "disabled"

            if result.get("status") == "disabled"

            else "failed"

        )

        alerts.update_one(

            {

                "_id": alert_id,

                "emailStatus": "sending"

            },

            {

                "$set": {

                    "emailStatus": status,

                    "emailError": result.get(

                        "message",

                        "Email delivery failed."

                    )

                }

            }

        )

        return False


# ==========================================
# Retry failed email notifications
# ==========================================

def retry_failed_emails(limit=50):

    if not SMTP_ENABLED:

        return {

            "processed": 0,

            "sent": 0

        }


    now = datetime.now(timezone.utc)

    maximum_attempts = EMAIL_MAX_RETRIES + 1

    retry_before = now - timedelta(

        minutes=EMAIL_RETRY_INTERVAL_MINUTES

    )


    pending_alerts = alerts.find(

        {

            "emailEnabled": True,

            "emailAttempts": {

                "$lt": maximum_attempts

            },

            "$or": [

                {
                    "emailStatus": "pending"
                },

                {

                    "emailStatus": "failed",

                    "lastEmailAttemptAt": {

                        "$lte": retry_before

                    }

                }

            ]

        },

        {
            "_id": 1
        }

    ).sort(

        "createdAt", 1

    ).limit(limit)


    processed = 0

    sent = 0


    for alert in pending_alerts:

        processed += 1

        try:

            if deliver_alert_email(
                alert["_id"]
            ):

                sent += 1

        except Exception:

            logger.exception(
                "Email retry failed."
            )


    return {

        "processed": processed,

        "sent": sent

    }


# ==========================================
# Retrieve user notifications
# ==========================================

def get_user_alerts(
    user_id,
    unread_only=False,
    website_id=None,
    page=1,
    limit=20
):

    page = max(1, min(int(page), 100000))

    limit = max(1, min(int(limit), 100))


    query = {

        "userId": str(user_id),

        "inAppEnabled": True

    }


    if unread_only:

        query["isRead"] = False


    if website_id is not None:

        object_id = to_object_id(
            website_id
        )

        if object_id is None:

            raise ValueError(
                "Invalid website ID"
            )

        query["websiteId"] = object_id


    total = alerts.count_documents(query)


    records = alerts.find(

        query

    ).sort(

        "createdAt", -1

    ).skip(

        (page - 1) * limit

    ).limit(limit)


    return {

        "records": [

            serialize_document(record)

            for record in records

        ],

        "total": total,

        "page": page,

        "limit": limit,

        "totalPages": (

            (total + limit - 1) // limit

        )

    }


# ==========================================
# Retrieve alert summary
# ==========================================

def get_alert_summary(user_id):

    query = {

        "userId": str(user_id),

        "inAppEnabled": True

    }


    total = alerts.count_documents(query)


    unread = alerts.count_documents({

        **query,

        "isRead": False

    })


    read = alerts.count_documents({

        **query,

        "isRead": True

    })


    high_severity = alerts.count_documents({

        **query,

        "severity": "high"

    })


    medium_severity = alerts.count_documents({

        **query,

        "severity": "medium"

    })


    low_severity = alerts.count_documents({

        **query,

        "severity": "low"

    })


    monitored_websites = alertSettings.count_documents({

        "userId": str(user_id),

        "monitoringEnabled": True

    })


    return {

        "total": total,

        "unread": unread,

        "read": read,

        "highSeverity": high_severity,

        "mediumSeverity": medium_severity,

        "lowSeverity": low_severity,

        "monitoredWebsites": monitored_websites

    }


# ==========================================
# Mark one alert as read
# ==========================================

def mark_alert_as_read(
    user_id,
    alert_id
):

    alert_id = to_object_id(alert_id)

    if alert_id is None:

        return False


    query = {

        "_id": alert_id,

        "userId": str(user_id),

        "inAppEnabled": True

    }


    result = alerts.update_one(

        {

            **query,

            "isRead": False

        },

        {

            "$set": {

                "isRead": True,

                "readAt": datetime.now(
                    timezone.utc
                )

            }

        }

    )


    if result.matched_count > 0:

        return True


    # Return success if already read

    return alerts.find_one(
        query,
        {"_id": 1}
    ) is not None


# ==========================================
# Mark all notifications as read
# ==========================================

def mark_all_alerts_as_read(user_id):

    result = alerts.update_many(

        {

            "userId": str(user_id),

            "inAppEnabled": True,

            "isRead": False

        },

        {

            "$set": {

                "isRead": True,

                "readAt": datetime.now(
                    timezone.utc
                )

            }

        }

    )

    return result.modified_count