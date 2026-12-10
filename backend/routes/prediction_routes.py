from flask import (
    Blueprint,
    request,
    jsonify,
    current_app
)

from bson import ObjectId

from database import websites

from routes.auth import token_required

from ml.traffic_prediction import (
    generate_prediction
)


prediction_bp = Blueprint(
    "prediction",
    __name__
)


# Generate hourly, daily or monthly predictions
@prediction_bp.route(
    "/api/prediction/<website_id>",
    methods=["GET"]
)
@token_required
def predict_traffic(
    current_user,
    website_id
):

    # Validate website ID
    if not ObjectId.is_valid(website_id):

        return jsonify({

            "success": False,

            "message": "Invalid website ID"

        }), 400

    # Verify website ownership
    website = websites.find_one({

        "_id": ObjectId(website_id),

        "userId": {
            "$in": [

                current_user["_id"],

                str(current_user["_id"])

            ]
        }

    })

    if not website:

        return jsonify({

            "success": False,

            "message": "Website not found"

        }), 404

    # Check website verification
    if not website.get("isVerified"):

        return jsonify({

            "success": False,

            "message": (
                "Please verify the website first"
            )

        }), 403

    # Retrieve prediction type
    prediction_type = request.args.get(

        "type",

        "daily"

    ).strip().lower()

    if prediction_type not in [

        "hourly",

        "daily",

        "monthly"

    ]:

        return jsonify({

            "success": False,

            "message": (
                "Prediction type must be "
                "hourly, daily or monthly"
            )

        }), 400

    # Retrieve demo mode
    demo = request.args.get(

        "demo",

        "false"

    ).lower() == "true"

    try:

        result = generate_prediction(

            website["_id"],

            prediction_type,

            demo

        )

        result["websiteId"] = str(
            website["_id"]
        )

        result["websiteName"] = website.get(
            "websiteName",
            ""
        )

        if not result["success"]:

            return jsonify(result), 422

        return jsonify(result), 200

    except Exception:

        current_app.logger.exception(
            "Traffic prediction failed"
        )

        return jsonify({

            "success": False,

            "message": (
                "Unable to generate traffic prediction. "
                "Check the backend terminal."
            )

        }), 500