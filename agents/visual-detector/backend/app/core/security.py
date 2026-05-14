import base64
import hashlib
from cryptography.fernet import Fernet, InvalidToken
from app.core.settings import settings


def _get_fernet() -> Fernet:
    key = settings.SECRET_KEY.strip()
    if key:
        try:
            # Validate it's a proper Fernet key (44 base64 chars)
            base64.urlsafe_b64decode(key + "==")
            return Fernet(key.encode())
        except Exception:
            pass
    # Local-dev fallback: deterministic key derived from a fixed seed
    seed = b"figma-test-agent-local-dev-only-"
    derived = hashlib.sha256(seed).digest()
    fallback_key = base64.urlsafe_b64encode(derived)
    return Fernet(fallback_key)


def encrypt_secret(value: str) -> str:
    return _get_fernet().encrypt(value.encode()).decode()


def decrypt_secret(encrypted: str) -> str:
    try:
        return _get_fernet().decrypt(encrypted.encode()).decode()
    except InvalidToken as exc:
        raise ValueError("Failed to decrypt secret — SECRET_KEY may have changed.") from exc


def mask_key(raw: str) -> str:
    if not raw or len(raw) < 8:
        return "••••••••••••••••"
    return raw[:6] + "••••••••••••••••"
