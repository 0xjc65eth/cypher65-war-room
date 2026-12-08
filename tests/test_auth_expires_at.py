"""expires_at in login/register is the ACCESS token expiry (as /refresh does)."""
import uuid

import jwt

import app as app_module

app = app_module.app


def _exp(token):
    return jwt.decode(token, options={"verify_signature": False})["exp"]


def test_register_and_login_report_access_expiry():
    app.config["TESTING"] = True
    client = app.test_client()
    user = f"exp{uuid.uuid4().hex[:10]}"
    reg = client.post("/api/auth/register", json={"username": user, "password": "probe-pass-123"})
    assert reg.status_code in (200, 201)
    body = reg.get_json()
    assert body["expires_at"] == _exp(body["access_token"])
    assert body["refresh_expires_at"] == _exp(body["refresh_token"])
    assert body["refresh_expires_at"] > body["expires_at"]

    login = client.post("/api/auth/login", json={"username": user, "password": "probe-pass-123"})
    data = login.get_json()
    assert data["expires_at"] == _exp(data["access_token"])
    assert data["refresh_expires_at"] == _exp(data["refresh_token"])
