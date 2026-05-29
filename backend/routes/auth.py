import jwt
import bcrypt
import datetime
import os
from functools import wraps
from flask import Blueprint, request, jsonify
from database import (
    db_get_all_users, db_upsert_user, db_update_user_fields, db_delete_user
)

auth_bp = Blueprint('auth', __name__)

JWT_SECRET = os.getenv("JWT_SECRET", "flood-monitor-secret-key-change-in-prod")
JWT_EXPIRY_HOURS = 8

ALL_PERMISSIONS = ["view_map", "view_iot", "manage_alerts", "manage_users", "manage_sensors", "manage_wards"]

ROLE_DEFAULT_PERMISSIONS = {
    "superadmin": ALL_PERMISSIONS,
    "admin":      ["view_map", "view_iot", "manage_alerts", "manage_sensors", "manage_wards"],
    "engineer":   ["view_map"],
}

# In-memory cache — loaded from DB on startup, kept in sync on every write
_users = {}


def _load_users():
    """Load all users from DB into the in-memory cache."""
    global _users
    _users = db_get_all_users()


def _seed_superadmin():
    u = os.getenv("ADMIN_USERNAME", "admin")
    p = os.getenv("ADMIN_PASSWORD", "admin123")
    if u not in _users:
        pw_hash = bcrypt.hashpw(p.encode(), bcrypt.gensalt())
        db_upsert_user(u, pw_hash, "superadmin", ALL_PERMISSIONS, "system")
        _users[u] = {
            "password_hash": pw_hash,
            "role": "superadmin",
            "permissions": ALL_PERMISSIONS,
            "created_by": "system",
        }


# ── Helpers ────────────────────────────────────────────────────────────────────

def generate_token(username, role, permissions):
    payload = {
        "username": username,
        "role": role,
        "permissions": permissions,
        "exp": datetime.datetime.utcnow() + datetime.timedelta(hours=JWT_EXPIRY_HOURS),
        "iat": datetime.datetime.utcnow(),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def verify_token(token):
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except (jwt.ExpiredSignatureError, jwt.InvalidTokenError):
        return None


def get_current_user():
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        return None
    return verify_token(auth_header.split(" ", 1)[1])


def login_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = get_current_user()
        if not user:
            return jsonify({"error": "Authentication required"}), 401
        request.current_user = user
        return f(*args, **kwargs)
    return decorated


def permission_required(perm):
    def decorator(f):
        @wraps(f)
        def decorated(*args, **kwargs):
            user = get_current_user()
            if not user:
                return jsonify({"error": "Authentication required"}), 401
            if perm not in user.get("permissions", []):
                return jsonify({"error": f"Permission '{perm}' required"}), 403
            request.current_user = user
            return f(*args, **kwargs)
        return decorated
    return decorator


def superadmin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = get_current_user()
        if not user:
            return jsonify({"error": "Authentication required"}), 401
        if user.get("role") != "superadmin":
            return jsonify({"error": "Superadmin access required"}), 403
        request.current_user = user
        return f(*args, **kwargs)
    return decorated


def admin_required(f):
    @wraps(f)
    def decorated(*args, **kwargs):
        user = get_current_user()
        if not user:
            return jsonify({"error": "Authentication required"}), 401
        if user.get("role") not in ("admin", "superadmin"):
            return jsonify({"error": "Admin access required"}), 403
        request.current_user = user
        return f(*args, **kwargs)
    return decorated


# ── Auth routes ────────────────────────────────────────────────────────────────

@auth_bp.route("/auth/login", methods=["POST"])
def login():
    data = request.json or {}
    username = data.get("username", "").strip()
    password = data.get("password", "")
    user = _users.get(username)
    if user and bcrypt.checkpw(password.encode(), user["password_hash"]):
        token = generate_token(username, user["role"], user["permissions"])
        return jsonify({
            "token": token,
            "username": username,
            "role": user["role"],
            "permissions": user["permissions"],
            "expires_in": JWT_EXPIRY_HOURS * 3600,
        })
    return jsonify({"error": "Invalid username or password"}), 401


@auth_bp.route("/auth/verify", methods=["GET"])
def verify():
    user = get_current_user()
    if user:
        return jsonify({
            "valid": True,
            "username": user["username"],
            "role": user["role"],
            "permissions": user.get("permissions", []),
        })
    return jsonify({"valid": False}), 401


@auth_bp.route("/auth/users", methods=["GET"])
@login_required
def list_users():
    caller = request.current_user
    result = []
    for uname, udata in _users.items():
        if caller["role"] == "engineer" and uname != caller["username"]:
            continue
        result.append({
            "username":   uname,
            "role":       udata["role"],
            "permissions": udata["permissions"],
            "created_by": udata.get("created_by", ""),
        })
    return jsonify(result)


@auth_bp.route("/auth/users", methods=["POST"])
@login_required
def create_user():
    caller = request.current_user
    data = request.json or {}

    username    = data.get("username", "").strip()
    password    = data.get("password", "")
    role        = data.get("role", "engineer")
    permissions = data.get("permissions", ROLE_DEFAULT_PERMISSIONS.get(role, []))

    if not username or not password:
        return jsonify({"error": "Username and password required"}), 400
    if len(username) < 3:
        return jsonify({"error": "Username min 3 characters"}), 400
    if len(password) < 6:
        return jsonify({"error": "Password min 6 characters"}), 400
    if username in _users:
        return jsonify({"error": "Username already exists"}), 409
    if role not in ("superadmin", "admin", "engineer"):
        return jsonify({"error": "Invalid role"}), 400
    if caller["role"] == "admin" and role in ("superadmin", "admin"):
        return jsonify({"error": "Admins can only create engineer accounts"}), 403
    if caller["role"] == "engineer":
        return jsonify({"error": "Engineers cannot create users"}), 403

    allowed = set(caller.get("permissions", []))
    permissions = [p for p in permissions if p in ALL_PERMISSIONS and p in allowed]

    pw_hash = bcrypt.hashpw(password.encode(), bcrypt.gensalt())
    db_upsert_user(username, pw_hash, role, permissions, caller["username"])
    _users[username] = {
        "password_hash": pw_hash,
        "role": role,
        "permissions": permissions,
        "created_by": caller["username"],
    }
    return jsonify({
        "message": f"User '{username}' created",
        "username": username,
        "role": role,
        "permissions": permissions,
    }), 201


@auth_bp.route("/auth/users/<username>", methods=["PUT"])
@login_required
def update_user(username):
    caller = request.current_user
    if username not in _users:
        return jsonify({"error": "User not found"}), 404

    target = _users[username]
    if target["role"] in ("superadmin", "admin") and caller["role"] != "superadmin":
        return jsonify({"error": "Only superadmin can modify admin accounts"}), 403
    if caller["role"] == "engineer":
        return jsonify({"error": "Engineers cannot modify users"}), 403

    data = request.json or {}
    new_permissions = None
    new_role = None

    if "permissions" in data:
        allowed = set(caller.get("permissions", []))
        new_permissions = [p for p in data["permissions"] if p in ALL_PERMISSIONS and p in allowed]
        _users[username]["permissions"] = new_permissions

    if "role" in data and caller["role"] == "superadmin":
        if data["role"] in ("superadmin", "admin", "engineer"):
            new_role = data["role"]
            _users[username]["role"] = new_role

    db_update_user_fields(username, role=new_role, permissions=new_permissions)

    return jsonify({
        "message": f"User '{username}' updated",
        "username": username,
        "role": _users[username]["role"],
        "permissions": _users[username]["permissions"],
    })


@auth_bp.route("/auth/users/<username>", methods=["DELETE"])
@login_required
def delete_user(username):
    caller = request.current_user
    if username not in _users:
        return jsonify({"error": "User not found"}), 404
    if username == caller["username"]:
        return jsonify({"error": "Cannot delete yourself"}), 400

    target = _users[username]
    if target["role"] in ("superadmin", "admin") and caller["role"] != "superadmin":
        return jsonify({"error": "Only superadmin can delete admin accounts"}), 403
    if caller["role"] == "engineer":
        return jsonify({"error": "Engineers cannot delete users"}), 403

    db_delete_user(username)
    del _users[username]
    return jsonify({"message": f"User '{username}' deleted"})


@auth_bp.route("/auth/permissions", methods=["GET"])
@login_required
def get_permissions():
    return jsonify({"all_permissions": ALL_PERMISSIONS})
