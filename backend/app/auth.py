from datetime import datetime, timedelta, timezone
import hashlib
import hmac
import os
import secrets
from typing import Optional

import jwt
from jwt.exceptions import InvalidTokenError
from fastapi.security import OAuth2PasswordBearer
from pydantic import BaseModel

_INSECURE_JWT_SECRETS = {
    "your-secret-key-change-in-production",
    "changeme",
    "secret",
}

SECRET_KEY = (os.getenv("JWT_SECRET") or "").strip()
if not SECRET_KEY or SECRET_KEY in _INSECURE_JWT_SECRETS or len(SECRET_KEY) < 32:
    raise ValueError(
        "JWT_SECRET environment variable must be set to a random string of at least 32 characters"
    )
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 7  # 7 дней

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="rooms/join")


class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: int
    username: str
    room_id: int
    room_code: str


class TokenData(BaseModel):
    username: Optional[str] = None
    user_id: Optional[int] = None
    room_id: Optional[int] = None
    room_code: Optional[str] = None


def hash_pin(pin: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256",
        pin.encode("utf-8"),
        bytes.fromhex(salt),
        100_000,
    ).hex()
    return f"{salt}${digest}"


def compute_pin_lookup(pin: str) -> str:
    return hmac.new(
        SECRET_KEY.encode("utf-8"),
        f"room-pin:{pin}".encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def verify_pin(pin: str, stored_hash: str) -> bool:
    try:
        salt, expected_digest = stored_hash.split("$", 1)
        salt_bytes = bytes.fromhex(salt)
    except ValueError:
        return False

    digest = hashlib.pbkdf2_hmac(
        "sha256",
        pin.encode("utf-8"),
        salt_bytes,
        100_000,
    ).hex()
    return hmac.compare_digest(digest, expected_digest)


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    to_encode = data.copy()
    expire = datetime.now(timezone.utc) + (
        expires_delta if expires_delta else timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    to_encode.update({"exp": expire})
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)


def decode_access_token(token: str) -> Optional[TokenData]:
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        username: Optional[str] = payload.get("sub")
        user_id: Optional[int] = payload.get("user_id")
        room_id: Optional[int] = payload.get("room_id")
        room_code: Optional[str] = payload.get("room_code")
        if username is None or user_id is None or room_id is None:
            return None
        return TokenData(
            username=username,
            user_id=user_id,
            room_id=room_id,
            room_code=room_code,
        )
    except InvalidTokenError:
        return None
