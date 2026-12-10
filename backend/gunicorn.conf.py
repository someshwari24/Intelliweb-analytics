
import os
import logging


# ==================================================
# 1. SERVER CONFIGURATION
# ==================================================

port = os.getenv("PORT", "10000")

bind = f"0.0.0.0:{port}"


# ==================================================
# 2. WORKER CONFIGURATION
# ==================================================

workers = 1

worker_class = "gthread"

threads = 2

timeout = 120

graceful_timeout = 30

keepalive = 5

# Do not load the application before creating workers
preload_app = False

# Disable automatic worker recycling
max_requests = 0


# ==================================================
# 3. LOGGING CONFIGURATION
# ==================================================

accesslog = "-"

errorlog = "-"

loglevel = "info"

capture_output = True

logger = logging.getLogger("gunicorn.error")


# ==================================================
# 4. SERVER STARTUP
# ==================================================

def on_starting(server):

    server.log.info(
        "Starting IntelliWeb Analytics production server."
    )


# ==================================================
# 5. SERVER READY
# ==================================================

def when_ready(server):

    server.log.info(
        "Gunicorn server is ready."
    )


# ==================================================
# 6. START AUTOMATED MONITORING
# ==================================================

def post_worker_init(worker):

    worker.log.info(
        "Initializing IntelliWeb Analytics worker."
    )

    from app import (
        initialize_scheduler,
        log_startup_information
    )

    # Display application startup information
    log_startup_information()

    scheduler_enabled = (
        os.getenv("SCHEDULER_ENABLED", "false")
        .strip()
        .lower()
        in ("true", "1", "yes")
    )

    if not scheduler_enabled:

        worker.log.info(
            "Automated monitoring is disabled."
        )

        return

    try:

        initialize_scheduler()

        worker.log.info(
            "Automated monitoring initialized successfully."
        )

    except Exception:

        worker.log.exception(
            "Failed to initialize automated monitoring."
        )

        raise


# ==================================================
# 7. STOP AUTOMATED MONITORING
# ==================================================

def worker_exit(server, worker):

    worker.log.info(
        "Shutting down IntelliWeb Analytics worker."
    )

    try:

        from services.monitoring_service import (
            stop_scheduler
        )

        stop_scheduler()

        worker.log.info(
            "Background scheduler stopped."
        )

    except Exception:

        worker.log.exception(
            "Error while stopping background scheduler."
        )


# ==================================================
# 8. SERVER SHUTDOWN
# ==================================================

def on_exit(server):

    server.log.info(
        "IntelliWeb Analytics production server stopped."
    )
