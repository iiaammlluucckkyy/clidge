import os
import logging
import json
import firebase_admin
from firebase_admin import credentials, auth, firestore
from app.config import Config

logger = logging.getLogger(__name__)

_firebase_initialized = False
_firestore_db = None

def init_firebase_admin():
    global _firebase_initialized, _firestore_db
    if _firebase_initialized:
        return _firestore_db

    service_account_path = Config.FIREBASE_SERVICE_ACCOUNT_PATH
    service_account_json = getattr(Config, 'FIREBASE_SERVICE_ACCOUNT_JSON', None)

    try:
        if service_account_json:
            try:
                service_dict = json.loads(service_account_json) if isinstance(service_account_json, str) else service_account_json
                cred = credentials.Certificate(service_dict)
                firebase_admin.initialize_app(cred)
                logger.info("Firebase Admin initialized with raw JSON environment variable")
            except Exception as json_err:
                logger.error(f"Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON: {json_err}")
                raise
        elif service_account_path and os.path.exists(service_account_path):
            cred = credentials.Certificate(service_account_path)
            firebase_admin.initialize_app(cred)
            logger.info(f"Firebase Admin initialized with certificate from: {service_account_path}")
        else:
            # Attempt default application credentials
            try:
                cred = credentials.ApplicationDefault()
                firebase_admin.initialize_app(cred, {'projectId': Config.FIREBASE_PROJECT_ID})
                logger.info("Firebase Admin initialized with ApplicationDefault credentials")
            except Exception as default_err:
                logger.warning(
                    f"ApplicationDefault credentials not found ({default_err}). "
                    "Running in Local Fallback / Test Mode for demonstration."
                )
                try:
                    # In test/dev mode without GCP creds, initialize dummy app
                    firebase_admin.initialize_app()
                except Exception:
                    pass

        try:
            _firestore_db = firestore.client()
        except Exception as db_err:
            logger.warning(f"Live Firestore client not available: {db_err}")
            _firestore_db = None

        _firebase_initialized = True
    except Exception as e:
        logger.error(f"Error during Firebase Admin initialization: {e}")
        _firebase_initialized = True

    return _firestore_db


def verify_firebase_token(id_token: str):
    """
    Verifies a Firebase Authentication ID token.
    Extracts and returns decoded user claims dictionary containing 'uid', 'email', etc.
    CRITICAL: Never accepts arbitrary student IDs from request bodies.
    """
    if not id_token or not isinstance(id_token, str):
        raise ValueError("Invalid authentication token format")

    init_firebase_admin()

    try:
        return auth.verify_id_token(id_token)
    except Exception as live_err:
        # Dev tokens exist only for local testing. They need an explicit opt-in
        # and are never accepted in production.
        if Config.dev_tokens_allowed() and id_token.startswith(("dev-token-", "mock-token-")):
            uid = id_token.replace("dev-token-", "").replace("mock-token-", "")
            role = "teacher" if (uid.startswith("fac-") or "teacher" in uid) else "student"
            return {"uid": uid, "user_id": uid, "role": role, "email": f"{uid}@example.test", "dev_token": True}

        logger.warning(f"Token verification failed: {live_err}")
        raise ValueError("Invalid or expired authentication token")


def load_user_profile(uid: str) -> dict:
    """Role and college come from the server-side profile, never from the request."""
    db = get_firestore_db()
    if db is None:
        return {}
    snap = db.collection('users').document(uid).get()
    return snap.to_dict() if snap.exists else {}


def get_firestore_db():
    global _firestore_db
    if not _firebase_initialized:
        return init_firebase_admin()
    return _firestore_db
