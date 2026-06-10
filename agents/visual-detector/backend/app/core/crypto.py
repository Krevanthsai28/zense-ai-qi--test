"""
AES-256-GCM encryption/decryption matching the Common Backend's `v1:iv:tag:ct` format.

The platform stores all integration secrets (API keys, tokens) encrypted with
ENCRYPTION_KEY using this format. This module lets the Python agent decrypt
them directly from the shared Postgres database.
"""
import base64
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def _get_key() -> bytes:
    # Prefer the value loaded from backend/.env via pydantic_settings; only
    # fall back to os.environ for shell-exported overrides. Without this, the
    # agent reads from os.environ alone — which is empty under uvicorn because
    # pydantic_settings populates the Settings instance, not the process env.
    raw = os.environ.get("ENCRYPTION_KEY", "")
    if not raw:
        from app.core.settings import settings
        raw = settings.ENCRYPTION_KEY
    if not raw:
        raise RuntimeError("ENCRYPTION_KEY is not set (checked os.environ and backend/.env)")
    return base64.b64decode(raw)


def decrypt_secret(payload: str) -> str:
    """
    Decrypt a ``v1:<iv-b64>:<authTag-b64>:<ciphertext-b64>`` string.

    The Node.js backend produces ``cipher.getAuthTag()`` separately, but the
    Python ``AESGCM.decrypt`` expects the tag appended to the ciphertext.
    """
    parts = payload.split(":")
    if len(parts) != 4 or parts[0] != "v1":
        raise ValueError("Invalid encrypted payload format — expected v1:iv:tag:ct")

    iv = base64.b64decode(parts[1])
    auth_tag = base64.b64decode(parts[2])
    ciphertext = base64.b64decode(parts[3])

    aes = AESGCM(_get_key())
    # AESGCM expects ciphertext || tag
    plaintext = aes.decrypt(iv, ciphertext + auth_tag, None)
    return plaintext.decode("utf-8")


def encrypt_secret(plaintext: str) -> str:
    """
    Encrypt a UTF-8 string into ``v1:<iv-b64>:<authTag-b64>:<ciphertext-b64>``.
    """
    iv = os.urandom(12)  # GCM standard IV length
    aes = AESGCM(_get_key())
    # AESGCM.encrypt returns ciphertext || tag (tag is last 16 bytes)
    ct_with_tag = aes.encrypt(iv, plaintext.encode("utf-8"), None)
    ciphertext = ct_with_tag[:-16]
    auth_tag = ct_with_tag[-16:]

    return ":".join([
        "v1",
        base64.b64encode(iv).decode(),
        base64.b64encode(auth_tag).decode(),
        base64.b64encode(ciphertext).decode(),
    ])


def mask_secret(value: str) -> str:
    if len(value) < 12:
        return "\u2022" * max(8, len(value))
    return f"{value[:4]}{'•' * 8}{value[-4:]}"
