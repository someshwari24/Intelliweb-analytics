import os
import logging
import threading

from datetime import datetime, timezone

from dotenv import load_dotenv

from apscheduler.schedulers.background import (
    BackgroundScheduler
)

from pymongo.errors import DuplicateKeyError

from database import (
    websites,
    anomalies,
    alertSettings
)

from ml.anomaly_detection import detect_anomalies

from services.alert_service import (
    create_alert,
    retry_failed_emails,
    to_datetime
)


# ==========================================
# Configuration
# ==========================================

load_dotenv()

logger = logging.getLogger(__name__)


SCHEDULER_ENABLED = (
    os.getenv(
        "SCHEDULER_ENABLED", "true"
    ).lower() == "true"
)


MONITORING_INTERVAL_MINUTES = max(
    1,
    int(
        os.getenv(
            "MONITORING_INTERVAL_MINUTES",
            "15"
        )
    )
)


MONITORING_TIMEZONE = os.getenv(
    "MONITORING_TIMEZONE",
    "UTC"
)


EMAIL_RETRY_INTERVAL_MINUTES = max(
    1,
    int(
        os.getenv(
            "EMAIL_RETRY_INTERVAL_MINUTES",
            "15"
        )
    )
)


# ==========================================
# Scheduler variables
# ==========================================

scheduler = None

scheduler_lock = threading.Lock()

monitoring_lock = threading.Lock()


# ==========================================
# Get latest completed traffic period
# ==========================================

def get_latest_completed_period(detection_type):

    from datetime import timedelta

    now = datetime.now(timezone.utc)


    if detection_type == "hourly":

        current_period = now.replace(
            minute=0,
            second=0,
            microsecond=0
        )

        return current_period - timedelta(hours=1)


    elif detection_type == "daily":

        current_period = now.replace(
            hour=0,
            minute=0,
            second=0,
            microsecond=0
        )

        return current_period - timedelta(days=1)


    elif detection_type == "monthly":

        current_month = now.replace(
            day=1,
            hour=0,
            minute=0,
            second=0,
            microsecond=0
        )

        previous_month = (
            current_month - timedelta(days=1)
        )

        return previous_month.replace(day=1)


    raise ValueError("Invalid detection type")


# ==========================================
# Save detected anomaly in MongoDB
# ==========================================

def save_anomaly(
    website,
    anomaly,
    detection_type
):

    website_id = website["_id"]

    period_start = to_datetime(
        anomaly["periodStart"]
    )

    now = datetime.now(timezone.utc)


    # Unique anomaly identifier

    query = {

        "websiteId": website_id,

        "detectionType": detection_type,

        "periodStart": period_start

    }


    # Anomaly information

    anomaly_data = {

        "pageViews": int(
            anomaly["pageViews"]
        ),

        "expectedTraffic": float(
            anomaly["expectedTraffic"]
        ),

        "anomalyScore": float(
            anomaly.get("anomalyScore", 0)
        ),

        "isAnomaly": True,

        "anomalyType": anomaly["anomalyType"],

        "severity": anomaly["severity"],

        "lastDetectedAt": now

    }


    try:

        result = anomalies.update_one(

            query,

            {

                "$setOnInsert": {

                    "status": "unresolved",

                    "detectedAt": now,

                    "source": "automated"

                },

                "$set": anomaly_data

            },

            upsert=True

        )


        return {

            "success": True,

            "created": (
                result.upserted_id is not None
            )

        }


    except DuplicateKeyError:

        # Another execution already saved it

        return {

            "success": True,

            "created": False

        }


# ==========================================
# Update monitoring status
# ==========================================

def update_monitoring_status(
    settings,
    status,
    message,
    processed_period=None,
    anomaly_count=0,
    alert_count=0
):

    update_data = {

        "lastCheckedAt": datetime.now(
            timezone.utc
        ),

        "lastMonitoringStatus": status,

        "lastMonitoringMessage": message,

        "lastAnomalyCount": anomaly_count,

        "lastAlertCount": alert_count

    }


    if processed_period is not None:

        update_data["lastProcessedPeriod"] = (
            processed_period
        )


    # Avoid overwriting a newer settings change

    query = {

        "_id": settings["_id"],

        "updatedAt": settings["updatedAt"]

    }


    alertSettings.update_one(

        query,

        {
            "$set": update_data
        }

    )


# ==========================================
# Monitor an individual website
# ==========================================

def monitor_website(settings):

    website_id = settings["websiteId"]


    result_summary = {

        "websiteId": str(website_id),

        "success": False,

        "skipped": False,

        "anomaliesDetected": 0,

        "newAnomalies": 0,

        "alertsCreated": 0

    }


    # ======================================
    # Retrieve verified website
    # ======================================

    website = websites.find_one({

        "_id": website_id,

        "isVerified": True

    })


    if website is None:

        result_summary["skipped"] = True

        result_summary["message"] = (
            "Website unavailable or not verified."
        )

        update_monitoring_status(

            settings,

            "skipped",

            result_summary["message"]

        )

        return result_summary


    # Validate website ownership

    if str(website["userId"]) != str(
        settings["userId"]
    ):

        result_summary["skipped"] = True

        result_summary["message"] = (
            "Website ownership mismatch."
        )

        return result_summary


    # ======================================
    # Retrieve monitoring configuration
    # ======================================

    detection_type = settings.get(
        "detectionType",
        "hourly"
    )

    contamination = float(

        settings.get(
            "contamination",
            0.05
        )

    )


    if detection_type not in (

        "hourly",
        "daily",
        "monthly"

    ):

        raise ValueError(
            "Invalid detection type"
        )


    if not 0.01 <= contamination <= 0.15:

        raise ValueError(
            "Invalid contamination value"
        )


    # ======================================
    # Determine latest completed period
    # ======================================

    latest_period = get_latest_completed_period(
        detection_type
    )


    last_processed = settings.get(
        "lastProcessedPeriod"
    )


    if last_processed is not None:

        last_processed = to_datetime(
            last_processed
        )


    # ======================================
    # Avoid processing the same period again
    # ======================================

    if (

        last_processed is not None

        and last_processed >= latest_period

    ):

        result_summary["success"] = True

        result_summary["skipped"] = True

        result_summary["message"] = (
            "No new completed traffic period."
        )

        update_monitoring_status(

            settings,

            "skipped",

            result_summary["message"]

        )

        return result_summary


    logger.info(

        "Monitoring website %s using %s detection",

        website_id,

        detection_type

    )


    # ======================================
    # Execute Isolation Forest
    # ======================================

    detection_result = detect_anomalies(

        website_id,

        detection_type,

        demo=False,

        contamination=contamination

    )


    # ======================================
    # Check detection result
    # ======================================

    if not detection_result.get(
        "success", False
    ):

        message = detection_result.get(

            "message",

            "Insufficient historical traffic data."

        )

        result_summary["skipped"] = True

        result_summary["message"] = message

        update_monitoring_status(

            settings,

            "waiting_for_data",

            message

        )

        return result_summary


    # Never process synthetic data

    if detection_result.get(
        "dataSource"
    ) != "real":

        raise ValueError(
            "Automated monitoring requires real data"
        )


    records = detection_result.get(
        "records",
        []
    )


    # ======================================
    # Select newly completed traffic periods
    # ======================================

    new_records = []


    for record in records:

        period_start = to_datetime(
            record["periodStart"]
        )


        if period_start > latest_period:

            continue


        if last_processed is None:

            # First monitoring execution:
            # Process only the latest period

            if period_start == latest_period:

                new_records.append(record)


        elif period_start > last_processed:

            # Process periods missed since
            # the previous successful execution

            new_records.append(record)


    # Process records in chronological order

    new_records.sort(

        key=lambda record: to_datetime(
            record["periodStart"]
        )

    )


    if not new_records:

        result_summary["success"] = True

        result_summary["skipped"] = True

        result_summary["message"] = (
            "No new traffic records to analyze."
        )

        update_monitoring_status(

            settings,

            "skipped",

            result_summary["message"]

        )

        return result_summary


    # ======================================
    # Process new traffic periods
    # ======================================

    detected_count = 0

    new_anomaly_count = 0

    alert_count = 0

    processed_period = last_processed


    for record in new_records:


        # Recheck current monitoring preferences

        current_settings = alertSettings.find_one({

            "_id": settings["_id"],

            "monitoringEnabled": True,

            "updatedAt": settings["updatedAt"]

        })


        if current_settings is None:

            result_summary["skipped"] = True

            result_summary["message"] = (
                "Monitoring settings changed."
            )

            return result_summary


        period_start = to_datetime(
            record["periodStart"]
        )


        # Ignore normal traffic periods

        if not record.get("isAnomaly", False):

            processed_period = period_start

            continue


        detected_count += 1


        # ==================================
        # Save anomaly in MongoDB
        # ==================================

        saved = save_anomaly(

            website,

            record,

            detection_type

        )


        if saved.get("created"):

            new_anomaly_count += 1


        # ==================================
        # Generate alert notification
        # ==================================

        alert_result = create_alert(

            website=website,

            anomaly=record,

            detection_type=detection_type,

            settings=current_settings,

            demo=False

        )


        if alert_result.get("created"):

            alert_count += 1


        processed_period = period_start


    # ======================================
    # Update successful monitoring status
    # ======================================

    update_monitoring_status(

        settings=settings,

        status="success",

        message="Monitoring completed successfully.",

        processed_period=processed_period,

        anomaly_count=detected_count,

        alert_count=alert_count

    )


    result_summary.update({

        "success": True,

        "anomaliesDetected": detected_count,

        "newAnomalies": new_anomaly_count,

        "alertsCreated": alert_count,

        "message": "Monitoring completed."

    })


    logger.info(

        "Website %s: %s anomalies, %s new alerts",

        website_id,

        detected_count,

        alert_count

    )


    return result_summary


# ==========================================
# Monitor all enabled websites
# ==========================================

def monitor_all_websites():

    # Prevent overlapping executions

    if not monitoring_lock.acquire(
        blocking=False
    ):

        logger.warning(
            "Monitoring is already running."
        )

        return {

            "success": False,

            "message": "Monitoring already running."

        }


    started_at = datetime.now(timezone.utc)


    summary = {

        "success": True,

        "websitesChecked": 0,

        "websitesSkipped": 0,

        "failedWebsites": 0,

        "anomaliesDetected": 0,

        "newAnomalies": 0,

        "alertsCreated": 0,

        "startedAt": started_at.isoformat()

    }


    try:

        logger.info(
            "Automated monitoring started."
        )


        # Retrieve websites with monitoring enabled

        settings_list = alertSettings.find({

            "monitoringEnabled": True

        })


        for settings in settings_list:

            summary["websitesChecked"] += 1


            try:

                result = monitor_website(
                    settings
                )


                if result.get("skipped"):

                    summary["websitesSkipped"] += 1


                elif not result.get("success"):

                    summary["failedWebsites"] += 1


                summary["anomaliesDetected"] += (
                    result.get(
                        "anomaliesDetected", 0
                    )
                )


                summary["newAnomalies"] += (
                    result.get(
                        "newAnomalies", 0
                    )
                )


                summary["alertsCreated"] += (
                    result.get(
                        "alertsCreated", 0
                    )
                )


            except Exception:

                summary["failedWebsites"] += 1

                logger.exception(

                    "Monitoring failed for website %s",

                    settings.get("websiteId")

                )


                try:

                    update_monitoring_status(

                        settings,

                        "error",

                        "Unable to monitor website."

                    )

                except Exception:

                    logger.exception(
                        "Unable to update monitoring status."
                    )


    except Exception:

        summary["success"] = False

        logger.exception(
            "Automated monitoring execution failed."
        )


    finally:

        monitoring_lock.release()


    finished_at = datetime.now(timezone.utc)


    summary["finishedAt"] = (
        finished_at.isoformat()
    )


    summary["durationSeconds"] = round(

        (
            finished_at - started_at
        ).total_seconds(),

        2

    )


    if summary["failedWebsites"] > 0:

        summary["success"] = False


    logger.info(

        "Monitoring summary: %s",

        summary

    )


    return summary


# ==========================================
# Scheduled email retry job
# ==========================================

def process_email_retries():

    try:

        result = retry_failed_emails(
            limit=50
        )

        logger.info(

            "Email retry summary: %s",

            result

        )

        return result


    except Exception:

        logger.exception(
            "Email retry execution failed."
        )

        return {

            "processed": 0,

            "sent": 0,

            "success": False

        }


# ==========================================
# Start background scheduler
# ==========================================

def start_scheduler():

    global scheduler


    if not SCHEDULER_ENABLED:

        logger.info(
            "Background scheduler is disabled."
        )

        return None


    with scheduler_lock:


        # Prevent duplicate scheduler instances
        # within the same Python process

        if scheduler is not None:

            if scheduler.running:

                return scheduler


        scheduler = BackgroundScheduler(

            timezone=MONITORING_TIMEZONE,

            daemon=True

        )


        # ==================================
        # Automated website monitoring job
        # ==================================

        scheduler.add_job(

            func=monitor_all_websites,

            trigger="interval",

            minutes=MONITORING_INTERVAL_MINUTES,

            id="website_monitoring",

            name="Automated Website Monitoring",

            replace_existing=True,

            max_instances=1,

            coalesce=True,

            misfire_grace_time=300,

            next_run_time=datetime.now(
                timezone.utc
            )

        )


        # ==================================
        # Email retry job
        # ==================================

        scheduler.add_job(

            func=process_email_retries,

            trigger="interval",

            minutes=EMAIL_RETRY_INTERVAL_MINUTES,

            id="email_retry",

            name="Retry Failed Email Notifications",

            replace_existing=True,

            max_instances=1,

            coalesce=True,

            misfire_grace_time=300

        )


        scheduler.start()


        logger.info(
            "Background scheduler started."
        )


        logger.info(

            "Monitoring interval: %s minutes",

            MONITORING_INTERVAL_MINUTES

        )


        logger.info(

            "Email retry interval: %s minutes",

            EMAIL_RETRY_INTERVAL_MINUTES

        )


        return scheduler


# ==========================================
# Stop background scheduler
# ==========================================

def stop_scheduler():

    global scheduler


    with scheduler_lock:


        if scheduler is not None:

            if scheduler.running:

                scheduler.shutdown(
                    wait=False
                )

                logger.info(
                    "Background scheduler stopped."
                )


            scheduler = None


# ==========================================
# Retrieve scheduler status
# ==========================================

def get_scheduler_status():

    running = (

        scheduler is not None

        and scheduler.running

    )


    jobs = []


    if running:

        for job in scheduler.get_jobs():

            jobs.append({

                "id": job.id,

                "name": job.name,

                "nextRunTime": (

                    job.next_run_time.isoformat()

                    if job.next_run_time

                    else None

                )

            })


    return {

        "enabled": SCHEDULER_ENABLED,

        "running": bool(running),

        "monitoringIntervalMinutes": (
            MONITORING_INTERVAL_MINUTES
        ),

        "emailRetryIntervalMinutes": (
            EMAIL_RETRY_INTERVAL_MINUTES
        ),

        "timezone": MONITORING_TIMEZONE,

        "jobs": jobs

    }