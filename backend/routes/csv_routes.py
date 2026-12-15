
from flask import (
    Blueprint,
    request,
    jsonify,
    current_app
)

from routes.auth import token_required

from services.csv_analysis_service import (
    analyze_csv_dataset
)


csv_bp = Blueprint(
    "csv_analytics",
    __name__
)


@csv_bp.route(
    "/api/csv/analyze",
    methods=["POST"]
)
@token_required
def analyze_csv(current_user):

    payload = request.get_json(silent=True)

    if not isinstance(payload, dict):

        return jsonify({
            "success": False,
            "message": "Invalid request."
        }), 400

    records = payload.get("records", [])

    kind = payload.get("type", "daily")

    if kind not in ["hourly", "daily", "monthly"]:

        return jsonify({
            "success": False,
            "message": "Invalid prediction type."
        }), 400

    try:

        result = analyze_csv_dataset(
            records,
            kind
        )

        return jsonify(result), 200

    except ValueError as error:

        return jsonify({
            "success": False,
            "message": str(error)
        }), 422

    except Exception:

        current_app.logger.exception(
            "CSV analysis failed"
        )

        return jsonify({
            "success": False,
            "message": (
                "Unable to analyze CSV dataset. "
                "Check the backend terminal."
            )
        }), 500
