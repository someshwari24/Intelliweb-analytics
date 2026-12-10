from flask import (
    Blueprint,
    request,
    jsonify,
    current_app
)

from bson import ObjectId

from datetime import datetime, timezone

from pymongo import ReturnDocument

from database import (
    websites,
    alertSettings
)

from routes.auth import token_required

from services.alert_service import (
    get_alert_settings,
    get_user_alerts,
    get_alert_summary,
    mark_alert_as_read,
    mark_all_alerts_as_read,
    serialize_document
)

from services.monitoring_service import (
    get_scheduler_status
)

from services.email_service import (
    is_email_configured
)


# ==========================================
# Create Blueprint
# ==========================================

alert_bp = Blueprint(
    "alert",
    __name__
)


# ==========================================
# Validate website ownership
# ==========================================

def get_owned_website(
    current_user,
    website_id
):

    if not ObjectId.is_valid(website_id):

        return None


    return websites.find_one({

        "_id": ObjectId(website_id),

        "userId": {

            "$in": [

                current_user["_id"],

                str(current_user["_id"])

            ]

        }

    })


# ==========================================
# GET: Retrieve all user alerts
# ==========================================

@alert_bp.route(
    "/api/alerts",
    methods=["GET"]
)
@token_required
def list_alerts(current_user):

    try:

        page = request.args.get(
            "page", 1, type=int
        )

        limit = request.args.get(
            "limit", 20, type=int
        )

        unread_value = request.args.get(
            "unread", "false"
        ).lower()


        if unread_value not in (
            "true", "false"
        ):

            return jsonify({

                "success": False,

                "message": "Invalid unread filter."

            }), 400


        unread_only = unread_value == "true"


        website_id = request.args.get(
            "websiteId"
        )


        # Validate optional website filter

        if website_id is not None:

            if not ObjectId.is_valid(
                website_id
            ):

                return jsonify({

                    "success": False,

                    "message": "Invalid website ID."

                }), 400


            website = get_owned_website(

                current_user,

                website_id

            )


            if website is None:

                return jsonify({

                    "success": False,

                    "message": "Website not found."

                }), 404


        # Retrieve notifications

        result = get_user_alerts(

            user_id=current_user["_id"],

            unread_only=unread_only,

            website_id=website_id,

            page=page,

            limit=limit

        )


        return jsonify({

            "success": True,

            **result

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to retrieve alerts."
        )

        return jsonify({

            "success": False,

            "message": "Unable to retrieve alerts."

        }), 500


# ==========================================
# GET: Alert summary
# ==========================================

@alert_bp.route(
    "/api/alerts/summary",
    methods=["GET"]
)
@token_required
def alert_summary(current_user):

    try:

        summary = get_alert_summary(

            current_user["_id"]

        )


        return jsonify({

            "success": True,

            **summary

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to retrieve alert summary."
        )

        return jsonify({

            "success": False,

            "message": "Unable to retrieve alert summary."

        }), 500


# ==========================================
# PATCH: Mark individual alert as read
# ==========================================

@alert_bp.route(
    "/api/alerts/<alert_id>/read",
    methods=["PATCH"]
)
@token_required
def read_alert(
    current_user,
    alert_id
):

    if not ObjectId.is_valid(alert_id):

        return jsonify({

            "success": False,

            "message": "Invalid alert ID."

        }), 400


    try:

        updated = mark_alert_as_read(

            user_id=current_user["_id"],

            alert_id=alert_id

        )


        if not updated:

            return jsonify({

                "success": False,

                "message": "Alert not found."

            }), 404


        return jsonify({

            "success": True,

            "message": "Alert marked as read.",

            "alertId": alert_id

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to update alert."
        )

        return jsonify({

            "success": False,

            "message": "Unable to update alert."

        }), 500


# ==========================================
# PATCH: Mark all alerts as read
# ==========================================

@alert_bp.route(
    "/api/alerts/read-all",
    methods=["PATCH"]
)
@token_required
def read_all_alerts(current_user):

    try:

        updated_count = mark_all_alerts_as_read(

            current_user["_id"]

        )


        return jsonify({

            "success": True,

            "message": "All alerts marked as read.",

            "updatedCount": updated_count

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to update all alerts."
        )

        return jsonify({

            "success": False,

            "message": "Unable to update alerts."

        }), 500


# ==========================================
# GET: Website alert settings
# ==========================================

@alert_bp.route(
    "/api/alerts/settings/<website_id>",
    methods=["GET"]
)
@token_required
def retrieve_alert_settings(
    current_user,
    website_id
):

    if not ObjectId.is_valid(website_id):

        return jsonify({

            "success": False,

            "message": "Invalid website ID."

        }), 400


    try:

        website = get_owned_website(

            current_user,

            website_id

        )


        if website is None:

            return jsonify({

                "success": False,

                "message": "Website not found."

            }), 404


        # Retrieve or create default settings

        settings = get_alert_settings(
            website
        )


        return jsonify({

            "success": True,

            "websiteId": str(website["_id"]),

            "websiteName": website.get(
                "websiteName", "Website"
            ),

            "isVerified": website.get(
                "isVerified", False
            ),

            "emailConfigured": is_email_configured(),

            "settings": serialize_document(
                settings
            )

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to retrieve alert settings."
        )

        return jsonify({

            "success": False,

            "message": "Unable to retrieve alert settings."

        }), 500


# ==========================================
# Validate alert settings
# ==========================================

def validate_settings(data):

    allowed_fields = {

        "monitoringEnabled",

        "detectionType",

        "contamination",

        "minimumSeverity",

        "spikeAlerts",

        "dropAlerts",

        "inAppEnabled",

        "emailEnabled"

    }


    unknown_fields = (
        set(data.keys()) - allowed_fields
    )


    if unknown_fields:

        return (

            None,

            "Invalid settings fields: "
            + ", ".join(sorted(unknown_fields))

        )


    if not data:

        return None, "No settings provided."


    validated = {}


    # ======================================
    # Validate Boolean fields
    # ======================================

    boolean_fields = [

        "monitoringEnabled",

        "spikeAlerts",

        "dropAlerts",

        "inAppEnabled",

        "emailEnabled"

    ]


    for field in boolean_fields:

        if field in data:

            if type(data[field]) is not bool:

                return (

                    None,

                    f"{field} must be true or false."

                )


            validated[field] = data[field]


    # ======================================
    # Validate detection type
    # ======================================

    if "detectionType" in data:

        detection_type = data["detectionType"]


        if detection_type not in (

            "hourly",

            "daily",

            "monthly"

        ):

            return (

                None,

                "Detection type must be hourly, "
                "daily or monthly."

            )


        validated["detectionType"] = (
            detection_type
        )


    # ======================================
    # Validate contamination
    # ======================================

    if "contamination" in data:

        contamination = data["contamination"]


        if type(contamination) not in (
            int, float
        ):

            return (

                None,

                "Contamination must be a number."

            )


        if not 0.01 <= contamination <= 0.15:

            return (

                None,

                "Contamination must be between "
                "0.01 and 0.15."

            )


        validated["contamination"] = float(
            contamination
        )


    # ======================================
    # Validate minimum severity
    # ======================================

    if "minimumSeverity" in data:

        severity = data["minimumSeverity"]


        if severity not in (

            "low",

            "medium",

            "high"

        ):

            return (

                None,

                "Minimum severity must be "
                "low, medium or high."

            )


        validated["minimumSeverity"] = severity


    return validated, None


# ==========================================
# PUT: Update website alert settings
# ==========================================

@alert_bp.route(
    "/api/alerts/settings/<website_id>",
    methods=["PUT"]
)
@token_required
def update_alert_settings(
    current_user,
    website_id
):

    if not ObjectId.is_valid(website_id):

        return jsonify({

            "success": False,

            "message": "Invalid website ID."

        }), 400


    try:

        # Validate website ownership

        website = get_owned_website(

            current_user,

            website_id

        )


        if website is None:

            return jsonify({

                "success": False,

                "message": "Website not found."

            }), 404


        # Retrieve JSON request body

        data = request.get_json(
            silent=True
        )


        if not isinstance(data, dict):

            return jsonify({

                "success": False,

                "message": "Valid JSON data is required."

            }), 400


        # Validate settings

        validated, error = validate_settings(
            data
        )


        if error:

            return jsonify({

                "success": False,

                "message": error

            }), 400


        # Retrieve existing settings

        existing_settings = get_alert_settings(
            website
        )


        # Merge existing and updated settings

        final_settings = {

            **existing_settings,

            **validated

        }


        # ==================================
        # Monitoring validation
        # ==================================

        if final_settings.get(
            "monitoringEnabled"
        ):

            if not website.get(
                "isVerified", False
            ):

                return jsonify({

                    "success": False,

                    "message": (
                        "Verify your website before "
                        "enabling monitoring."
                    )

                }), 403


            # At least one notification channel

            if not (

                final_settings.get(
                    "inAppEnabled"
                )

                or final_settings.get(
                    "emailEnabled"
                )

            ):

                return jsonify({

                    "success": False,

                    "message": (
                        "Enable at least one "
                        "notification channel."
                    )

                }), 400


            # At least one anomaly type

            if not (

                final_settings.get(
                    "spikeAlerts"
                )

                or final_settings.get(
                    "dropAlerts"
                )

            ):

                return jsonify({

                    "success": False,

                    "message": (
                        "Enable at least one "
                        "anomaly alert type."
                    )

                }), 400


        # ==================================
        # Reset monitoring period if required
        # ==================================

        detection_type_changed = (

            existing_settings.get(
                "detectionType"
            )

            != final_settings.get(
                "detectionType"
            )

        )


        monitoring_reenabled = (

            not existing_settings.get(
                "monitoringEnabled", False
            )

            and final_settings.get(
                "monitoringEnabled", False
            )

        )


        sensitivity_changed = (

            existing_settings.get(
                "contamination"
            )

            != final_settings.get(
                "contamination"
            )

        )


        if (

            detection_type_changed

            or monitoring_reenabled

            or sensitivity_changed

        ):

            validated["lastProcessedPeriod"] = None

            validated["lastCheckedAt"] = None

            validated["lastMonitoringStatus"] = (
                "pending"
            )

            validated["lastMonitoringMessage"] = (
                "Waiting for the next monitoring execution."
            )

            validated["lastAnomalyCount"] = 0

            validated["lastAlertCount"] = 0


        # ==================================
        # Handle disabled monitoring
        # ==================================

        if not final_settings.get(
            "monitoringEnabled", False
        ):

            validated["lastMonitoringStatus"] = (
                "disabled"
            )

            validated["lastMonitoringMessage"] = (
                "Automated monitoring is disabled."
            )


        validated["updatedAt"] = datetime.now(
            timezone.utc
        )


        # ==================================
        # Update MongoDB
        # ==================================

        updated_settings = (
            alertSettings.find_one_and_update(

                {

                    "_id": existing_settings["_id"],

                    "websiteId": website["_id"],

                    "userId": str(
                        current_user["_id"]
                    ),

                    "updatedAt": existing_settings[
                        "updatedAt"
                    ]

                },

                {

                    "$set": validated

                },

                return_document=ReturnDocument.AFTER

            )
        )


        if updated_settings is None:

            return jsonify({

                "success": False,

                "message": (
                    "Settings changed during the update. "
                    "Refresh and try again."
                )

            }), 409


        # ==================================
        # Check email availability
        # ==================================

        email_configured = is_email_configured()

        warning = None


        if (

            updated_settings.get("emailEnabled")

            and not email_configured

        ):

            warning = (

                "Email preferences saved, but SMTP "

                "is not configured on the server."

            )


        return jsonify({

            "success": True,

            "message": (
                "Alert settings updated successfully."
            ),

            "warning": warning,

            "emailConfigured": email_configured,

            "settings": serialize_document(
                updated_settings
            )

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to update alert settings."
        )

        return jsonify({

            "success": False,

            "message": "Unable to update alert settings."

        }), 500


# ==========================================
# GET: Scheduler status
# ==========================================

@alert_bp.route(
    "/api/alerts/scheduler/status",
    methods=["GET"]
)
@token_required
def scheduler_status(current_user):

    try:

        status = get_scheduler_status()


        return jsonify({

            "success": True,

            **status,

            "emailConfigured": is_email_configured()

        }), 200


    except Exception:

        current_app.logger.exception(
            "Unable to retrieve scheduler status."
        )

        return jsonify({

            "success": False,

            "message": "Unable to retrieve scheduler status."

        }), 500