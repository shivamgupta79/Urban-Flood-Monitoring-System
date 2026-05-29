import os
from dotenv import load_dotenv
load_dotenv()

from flask import Flask, jsonify
from flask_cors import CORS
from database import init_db
from routes.predict import predict_bp
from routes.wards import wards_bp, _load_wards
from routes.iot import iot_bp
from routes.alerts import alerts_bp, _load_alerts
from routes.auth import auth_bp, _load_users, _seed_superadmin
from routes.sensors import sensors_bp, _load_sensors
from routes.evacuation import evacuation_bp
from routes.ml_admin import ml_admin_bp, load_division_geo_cache
from routes.forecast import forecast_bp
from routes.anomalies import anomalies_bp
from routes.flood_spread import flood_spread_bp

# Initialise DB tables (creates tables if they don't exist, runs migrations)
init_db()

# Load persisted data into in-memory caches
_load_users()
_seed_superadmin()
_load_sensors()
_load_wards()
_load_alerts()

# Load AI/ML caches
load_division_geo_cache()

from services.alert_deduplicator import load_dedup_state
load_dedup_state()

from services.flood_spread import build_adjacency_graph_on_startup
build_adjacency_graph_on_startup()

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("FLASK_SECRET_KEY", "flood-monitor-flask-secret-change-in-prod")

CORS(app, resources={r"/*": {"origins": "*"}}, supports_credentials=False)

# Note: supports_credentials=False is intentional when origins="*".
# JWT tokens are sent via Authorization header (not cookies), so credentials
# mode is not needed. If you switch to cookie-based auth, change origins to
# a specific list and set supports_credentials=True.

app.register_blueprint(auth_bp)
app.register_blueprint(predict_bp)
app.register_blueprint(wards_bp)
app.register_blueprint(iot_bp)
app.register_blueprint(alerts_bp)
app.register_blueprint(sensors_bp)
app.register_blueprint(evacuation_bp)
app.register_blueprint(ml_admin_bp)
app.register_blueprint(forecast_bp)
app.register_blueprint(anomalies_bp)
app.register_blueprint(flood_spread_bp)


@app.route("/")
def index():
    return jsonify({"status": "ok"})


@app.errorhandler(404)
def not_found(e):
    return jsonify({"error": "Route not found"}), 404


@app.errorhandler(403)
def forbidden(e):
    return jsonify({"error": "Forbidden"}), 403


@app.errorhandler(500)
def server_error(e):
    return jsonify({"error": "Internal server error"}), 500


if __name__ == "__main__":
    # threaded=True is required for SSE — each client gets its own thread
    # use_reloader=False prevents the reloader from killing SSE connections on file save
    app.run(debug=True, host="0.0.0.0", port=5000, threaded=True, use_reloader=False)
