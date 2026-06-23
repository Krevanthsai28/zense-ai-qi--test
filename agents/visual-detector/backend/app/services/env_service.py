"""
Build the environment variable dict that is passed to the Playwright subprocess.
Because dotenv.config() in Node does NOT override pre-set env vars, these values
take precedence over whatever is in the Playwright project's .env file.
"""
import os
from typing import Optional

from app.core.device_profiles import get_profile
from app.core.cloud_devices import get_device
from app.core.paths import run_reports_dir
from app.core.settings import settings


def build_playwright_env(
    target_url: str,
    figma_token: str,
    figma_file_key: str,
    figma_node_id: Optional[str] = None,
    max_diff_pixels: int = 100,
    max_diff_pixel_ratio: float = 0.01,
    device_profile: str = "desktop",
    http_auth_username: Optional[str] = None,
    http_auth_password: Optional[str] = None,
    mobile_mode: Optional[str] = None,
    cloud_platform: Optional[str] = None,
    cloud_device_id: Optional[str] = None,
    cloud_browser: Optional[str] = None,
    lt_username: Optional[str] = None,
    lt_access_key: Optional[str] = None,
    run_id: Optional[str] = None,
) -> dict[str, str]:
    """
    Returns a dict that, when merged into subprocess env, overrides the
    Playwright project's .env values for this specific run.
    """
    profile = get_profile(device_profile)

    env: dict[str, str] = {
        **os.environ,
        "BASE_URL": target_url,
        "FIGMA_TOKEN": figma_token,
        "FIGMA_FILE_KEY": figma_file_key,
        "MAX_DIFF_PIXELS": str(max_diff_pixels),
        "MAX_DIFF_PIXEL_RATIO": str(max_diff_pixel_ratio),
        "VIEWPORT_WIDTH": str(profile["viewportWidth"]),
        "VIEWPORT_HEIGHT": str(profile["viewportHeight"]),
        "DEVICE_SCALE_FACTOR": str(profile["deviceScaleFactor"]),
        "COLOR_SCHEME": "light",
        "ENABLE_FIGMA_CACHE": "false",
        "MAX_RETRIES_LOCAL": "1",
        "MAX_RETRIES_CI": "2",
        "LOG_LEVEL": "info",
    }
    if figma_node_id:
        env["FIGMA_NODE_ID_PRODUCT_PAGE"] = figma_node_id
    if http_auth_username:
        env["HTTP_AUTH_USERNAME"] = http_auth_username
        env["HTTP_AUTH_PASSWORD"] = http_auth_password or ""
    if run_id:
        env["RUN_ID"] = run_id
        # Tell the Playwright spec where to drop the axe-results.json and
        # link-health.json so the backend can read them after the subprocess
        # exits. The dir is inside run_reports_dir (persistent), not the
        # workspace (which gets destroyed).
        env["MK_EXTRAS_DIR"] = str(run_reports_dir(run_id) / "mk-extras")

    # Cloud device mode — inject LambdaTest credentials and device config
    if mobile_mode == "cloud-device" and cloud_platform and cloud_device_id:
        device = get_device(cloud_platform, cloud_device_id)
        if device and lt_username and lt_access_key:
            env["CLOUD_DEVICE_MODE"] = "true"
            env["LT_USERNAME"] = lt_username
            env["LT_ACCESS_KEY"] = lt_access_key
            env["LT_PLATFORM_NAME"] = cloud_platform
            env["LT_DEVICE_NAME"] = device["deviceName"]
            env["LT_PLATFORM_VERSION"] = device["platformVersion"]
            env["LT_BROWSER"] = cloud_browser or ("safari" if cloud_platform == "ios" else "chrome")
            # Use a higher diff threshold for real device comparisons
            env["MAX_DIFF_PIXEL_RATIO"] = "0.15"

    # ── Node TLS trust ───────────────────────────────────────────────────
    # The Playwright subprocess opens a WSS handshake to LambdaTest
    # (_android.connect → wss://cdp.lambdatest.com). Node uses its OWN CA
    # trust store and ignores Python's httpx verify= / SSL_VERIFY, so behind a
    # TLS-inspecting corporate proxy the handshake fails with
    # "unable to get local issuer certificate" even when Figma/LLM (Python)
    # succeed. Mirror the Python-side knob so one flag is consistent:
    #   • NODE_EXTRA_CA_CERTS (secure) already flows through from os.environ
    #     above — point it at the corporate root CA to trust the proxy chain.
    #   • SSL_VERIFY=false (dev/demo bypass) disables Node verification too.
    if not settings.SSL_VERIFY:
        env["NODE_TLS_REJECT_UNAUTHORIZED"] = "0"

    return env
