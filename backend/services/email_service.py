import os
import ssl
import smtplib
import logging

from email.message import EmailMessage
from email.utils import formataddr
from html import escape
from datetime import datetime, timezone
from urllib.parse import urlencode

from dotenv import load_dotenv


# ==========================================
# Load environment variables
# ==========================================

load_dotenv()

logger = logging.getLogger(__name__)


# ==========================================
# SMTP Configuration
# ==========================================

SMTP_ENABLED = (
    os.getenv("SMTP_ENABLED", "false").lower()
    == "true"
)

SMTP_HOST = os.getenv(
    "SMTP_HOST",
    "smtp.gmail.com"
)

SMTP_PORT = int(
    os.getenv("SMTP_PORT", "587")
)

SMTP_USE_TLS = (
    os.getenv("SMTP_USE_TLS", "true").lower()
    == "true"
)

SMTP_USERNAME = os.getenv(
    "SMTP_USERNAME", ""
)

SMTP_PASSWORD = os.getenv(
    "SMTP_PASSWORD", ""
)

SMTP_FROM_EMAIL = os.getenv(
    "SMTP_FROM_EMAIL",
    SMTP_USERNAME
)

SMTP_FROM_NAME = os.getenv(
    "SMTP_FROM_NAME",
    "IntelliWeb Analytics"
)

SMTP_TIMEOUT_SECONDS = int(
    os.getenv("SMTP_TIMEOUT_SECONDS", "30")
)

FRONTEND_URL = os.getenv(
    "FRONTEND_URL",
    "http://localhost:5173"
).rstrip("/")


# ==========================================
# Check SMTP configuration
# ==========================================

def is_email_configured():

    return bool(

        SMTP_ENABLED

        and SMTP_HOST

        and SMTP_USERNAME

        and SMTP_PASSWORD

        and SMTP_FROM_EMAIL

        and SMTP_USE_TLS

    )


# ==========================================
# General email sending function
# ==========================================

def send_email(
    recipient,
    subject,
    text_body,
    html_body=None
):

    if not SMTP_ENABLED:

        return {

            "success": False,

            "status": "disabled",

            "message": "Email notifications are disabled."

        }


    if not is_email_configured():

        return {

            "success": False,

            "status": "failed",

            "message": "SMTP configuration is incomplete."

        }


    if not isinstance(recipient, str) or not recipient.strip():

        return {

            "success": False,

            "status": "failed",

            "message": "Recipient email is required."

        }


    try:

        # Create email message

        message = EmailMessage()

        message["Subject"] = subject

        message["From"] = formataddr(

            (
                SMTP_FROM_NAME,
                SMTP_FROM_EMAIL
            )

        )

        message["To"] = recipient


        # Plain text email

        message.set_content(text_body)


        # HTML email

        if html_body:

            message.add_alternative(

                html_body,

                subtype="html"

            )


        # Secure SSL context

        context = ssl.create_default_context()


        # Connect to SMTP server

        with smtplib.SMTP(

            SMTP_HOST,

            SMTP_PORT,

            timeout=SMTP_TIMEOUT_SECONDS

        ) as server:

            server.ehlo()

            server.starttls(context=context)

            server.ehlo()


            # Authenticate SMTP account

            server.login(

                SMTP_USERNAME,

                SMTP_PASSWORD

            )


            # Send email

            refused = server.send_message(message)

            if refused:

                raise smtplib.SMTPRecipientsRefused(
                    refused
                )


        logger.info(
            "Email submitted successfully."
        )


        return {

            "success": True,

            "status": "sent",

            "message": "Email submitted successfully.",

            "sentAt": datetime.now(timezone.utc)

        }


    except smtplib.SMTPAuthenticationError:

        logger.error(
            "SMTP authentication failed."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "SMTP authentication failed."

        }


    except smtplib.SMTPRecipientsRefused:

        logger.error(
            "SMTP recipient refused."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "Recipient email was rejected."

        }


    except (TimeoutError, OSError):

        logger.error(
            "SMTP connection failed."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "Unable to connect to SMTP server."

        }


    except smtplib.SMTPException:

        logger.error(
            "SMTP delivery failed."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "SMTP delivery failed."

        }


    except Exception:

        logger.error(
            "Unexpected email delivery error."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "Unable to send email."

        }


# ==========================================
# Format date and time
# ==========================================

def format_datetime(value):

    if value is None:

        return "Not available"


    if isinstance(value, str):

        try:

            value = datetime.fromisoformat(
                value.replace("Z", "+00:00")
            )

        except ValueError:

            return value


    if isinstance(value, datetime):

        if value.tzinfo is None:

            value = value.replace(
                tzinfo=timezone.utc
            )

        return value.astimezone(
            timezone.utc
        ).strftime(

            "%d %B %Y, %I:%M %p UTC"

        )


    return str(value)


# ==========================================
# Calculate traffic percentage change
# ==========================================

def calculate_percentage_change(
    actual,
    expected
):

    actual = float(actual)

    expected = float(expected)


    if expected <= 0:

        return None


    return round(

        ((actual - expected) / expected) * 100,

        2

    )


# ==========================================
# Generate anomaly email content
# ==========================================

def build_anomaly_email(user, alert):

    username = str(
        user.get("name") or "Website Administrator"
    )

    website_name = str(
        alert.get("websiteName") or "Your Website"
    )

    website_id = str(
        alert.get("websiteId", "")
    )

    anomaly_type = alert.get(
        "anomalyType",
        "traffic_spike"
    )

    severity = str(
        alert.get("severity", "medium")
    ).lower()

    detection_type = str(
        alert.get("detectionType", "hourly")
    ).capitalize()

    actual = int(
        alert.get("pageViews", 0)
    )

    expected = float(
        alert.get("expectedTraffic", 0)
    )

    period = format_datetime(
        alert.get("periodStart")
    )

    detected_at = format_datetime(
        alert.get("createdAt")
    )


    # ======================================
    # Determine anomaly type
    # ======================================

    if anomaly_type == "traffic_spike":

        title = "Traffic Spike Detected"

        description = (
            "Our monitoring system detected an "
            "unusually high amount of website traffic."
        )

    else:

        title = "Traffic Drop Detected"

        description = (
            "Our monitoring system detected an "
            "unusually low amount of website traffic."
        )


    # ======================================
    # Determine severity color
    # ======================================

    severity_colors = {

        "high": "#dc2626",

        "medium": "#d97706",

        "low": "#2563eb"

    }

    color = severity_colors.get(
        severity,
        "#6b7280"
    )


    # ======================================
    # Calculate traffic change
    # ======================================

    percentage = calculate_percentage_change(

        actual,

        expected

    )

    if percentage is None:

        percentage_text = (
            "Not available (zero baseline)"
        )

    else:

        percentage_text = (
            f"{percentage:+.2f}%"
        )


    # ======================================
    # Dashboard URL
    # ======================================

    query = urlencode({

        "websiteId": website_id

    })

    dashboard_url = (

        f"{FRONTEND_URL}/anomalies?{query}"

    )


    # ======================================
    # Email subject
    # ======================================

    safe_subject_name = (

        website_name.replace("\r", " ")
                    .replace("\n", " ")

    )

    subject = (

        f"[{severity.upper()}] "

        f"{title} - {safe_subject_name}"

    )


    # ======================================
    # Plain text email
    # ======================================

    text_body = f"""
Dear {username},

{description}

Website: {website_name}

Alert: {title}

Severity: {severity.upper()}

Detection Type: {detection_type}

Actual Page Views: {actual}

Expected Traffic: {expected:.2f}

Traffic Change: {percentage_text}

Anomaly Period: {period}

Detected At: {detected_at}

Algorithm: Isolation Forest

Please review your website analytics to investigate
this unusual traffic activity.

View Anomalies:

{dashboard_url}

Regards,
IntelliWeb Analytics Team

This is an automated notification.
"""


    # ======================================
    # Escape dynamic HTML values
    # ======================================

    safe_username = escape(username)

    safe_website = escape(website_name)

    safe_title = escape(title)

    safe_description = escape(description)

    safe_severity = escape(severity.upper())

    safe_detection = escape(detection_type)

    safe_percentage = escape(percentage_text)

    safe_period = escape(period)

    safe_detected_at = escape(detected_at)

    safe_url = escape(
        dashboard_url,
        quote=True
    )


    # ======================================
    # HTML email template
    # ======================================

    html_body = f"""
<!DOCTYPE html>

<html lang="en">

<head>

    <meta charset="UTF-8">

    <meta
        name="viewport"
        content="width=device-width, initial-scale=1.0"
    >

</head>

<body style="
    margin: 0;
    padding: 20px;
    background-color: #f5f7fb;
    font-family: Arial, sans-serif;
    color: #1f2937;
">

    <div style="
        max-width: 650px;
        margin: auto;
        background-color: #ffffff;
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        overflow: hidden;
    ">

        <div style="
            background-color: #5145cd;
            padding: 25px;
            color: white;
            text-align: center;
        ">

            <h1 style="margin: 0;">
                IntelliWeb Analytics
            </h1>

            <p>
                Automated Monitoring Service
            </p>

        </div>


        <div style="padding: 25px;">

            <h2 style="color: {color};">

                {safe_title}

            </h2>


            <p>

                Dear {safe_username},

            </p>


            <p>

                {safe_description}

            </p>


            <p>

                <strong>Website:</strong>

                {safe_website}

            </p>


            <span style="
                background-color: {color};
                color: white;
                padding: 8px 14px;
                border-radius: 6px;
                display: inline-block;
            ">

                {safe_severity} SEVERITY

            </span>


            <table style="
                width: 100%;
                border-collapse: collapse;
                margin-top: 25px;
            ">

                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Detection Type

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        {safe_detection}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Actual Page Views

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                        color: {color};
                        font-weight: bold;
                    ">

                        {actual}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Expected Traffic

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        {expected:.2f}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Traffic Change

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                        color: {color};
                        font-weight: bold;
                    ">

                        {safe_percentage}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Anomaly Period

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        {safe_period}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Detected At

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        {safe_detected_at}

                    </td>

                </tr>


                <tr>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Algorithm

                    </td>

                    <td style="
                        padding: 12px;
                        border: 1px solid #e5e7eb;
                    ">

                        Isolation Forest

                    </td>

                </tr>

            </table>


            <p style="margin-top: 25px;">

                Please review your website analytics
                to investigate this unusual traffic
                activity.

            </p>


            <div style="
                text-align: center;
                margin: 30px 0;
            ">

                <a
                    href="{safe_url}"
                    style="
                        background-color: #5145cd;
                        color: white;
                        padding: 14px 25px;
                        text-decoration: none;
                        border-radius: 8px;
                        display: inline-block;
                    "
                >

                    View Anomalies

                </a>

            </div>


            <p>

                Regards,<br>

                <strong>
                    IntelliWeb Analytics Team
                </strong>

            </p>

        </div>


        <div style="
            background-color: #f3f4f6;
            text-align: center;
            padding: 20px;
            font-size: 12px;
            color: #6b7280;
        ">

            This is an automated notification from
            IntelliWeb Analytics.

            <br><br>

            You can manage email preferences
            in your website alert settings.

        </div>

    </div>

</body>

</html>
"""

    return subject, text_body, html_body


# ==========================================
# Send anomaly notification
# ==========================================

def send_anomaly_email(user, alert):

    recipient = user.get("email")


    if not recipient:

        return {

            "success": False,

            "status": "failed",

            "message": "User email address is missing."

        }


    try:

        subject, text_body, html_body = (

            build_anomaly_email(

                user,

                alert

            )

        )

        return send_email(

            recipient,

            subject,

            text_body,

            html_body

        )


    except Exception:

        logger.error(
            "Unable to prepare anomaly email."
        )

        return {

            "success": False,

            "status": "failed",

            "message": "Unable to prepare anomaly email."

        }