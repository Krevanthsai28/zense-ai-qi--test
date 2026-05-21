"""
Visual Comparison Service — Applitools Eyes–style image comparison engine.

Features:
  - Diff modes: side-by-side metadata, highlighted diff, overlay blend
  - Match levels: strict (pixel), layout (structural), content (text-only), dynamic (AI)
  - Ignore regions: mask out user-defined rectangles before comparison
  - Screenshot discovery and serving
"""
from __future__ import annotations

import base64
import hashlib
import io
import json
import logging
from pathlib import Path
from typing import Optional

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app.core.paths import (
    STORAGE_DIR,
    run_reports_dir,
    run_baseline_dir,
    PLAYWRIGHT_PROJECT_DIR,
)

logger = logging.getLogger(__name__)

COMPARISON_DIR = STORAGE_DIR / "comparisons"

# ── Screenshot discovery ──────────────────────────────────────────────────────


def _find_pngs_recursive(directory: Path) -> list[Path]:
    if not directory.exists():
        return []
    return list(directory.rglob("*.png"))


def find_screenshots(run_id: str) -> dict[str, Optional[str]]:
    """Locate expected / actual / diff PNGs for a run."""
    reports = run_reports_dir(run_id)
    baseline_dir = run_baseline_dir(run_id)
    result: dict[str, Optional[str]] = {
        "expected": None,
        "actual": None,
        "diff": None,
        "baseline_png": None,
    }

    baseline_img = baseline_dir / "figma-page-baseline.png"
    if baseline_img.exists():
        result["baseline_png"] = str(baseline_img)

    # Search 1: per-run test-results (copied during artifact collection)
    run_test_results = reports / "test-results"
    if run_test_results.exists():
        for png_file in _find_pngs_recursive(run_test_results):
            _classify_png(png_file, result)

    # Search 2: per-run playwright-report/data (sha-hashed, less useful)
    for png_file in _find_pngs_recursive(reports / "playwright-report"):
        _classify_png(png_file, result)

    # Search 3: live playwright-runner/test-results (latest run only)
    pw_test_results = PLAYWRIGHT_PROJECT_DIR / "test-results"
    if pw_test_results.exists():
        for png_file in _find_pngs_recursive(pw_test_results):
            _classify_png(png_file, result)

    # Fallback: if no expected image found, use Figma baseline
    if not result["expected"] and result["baseline_png"]:
        result["expected"] = result["baseline_png"]

    return result


def _classify_png(png_file: Path, result: dict) -> None:
    """Classify a PNG as expected, actual, or diff based on its filename."""
    name = png_file.name.lower()
    # Skip test-failed screenshots and attachment hashes
    if name.startswith("test-failed"):
        return
    # Check diff FIRST — "diff" in name takes priority over other patterns
    # because diff files may also contain "figma-design" in the name
    if "diff" in name:
        if not result["diff"]:
            result["diff"] = str(png_file)
    elif "actual" in name or "received" in name:
        if not result["actual"]:
            result["actual"] = str(png_file)
    elif "expected" in name or "visual-expected" in name:
        if not result["expected"]:
            result["expected"] = str(png_file)


def get_screenshot_urls(run_id: str) -> dict[str, Optional[str]]:
    """Return API-servable URLs for each screenshot."""
    paths = find_screenshots(run_id)
    urls: dict[str, Optional[str]] = {}
    for key, path_str in paths.items():
        if path_str:
            urls[key] = f"/api/comparison/{run_id}/image/{key}"
        else:
            urls[key] = None
    return urls


def get_screenshot_bytes(run_id: str, image_key: str) -> Optional[bytes]:
    """Return raw PNG bytes for a particular screenshot key."""
    paths = find_screenshots(run_id)
    path_str = paths.get(image_key)
    if not path_str:
        return None
    p = Path(path_str)
    if p.exists():
        return p.read_bytes()
    return None


# ── Image dimensions ──────────────────────────────────────────────────────────


def get_image_dimensions(run_id: str) -> dict:
    """Return width/height for expected and actual images."""
    paths = find_screenshots(run_id)
    dims: dict = {}
    for key in ("expected", "actual", "baseline_png"):
        if paths.get(key):
            try:
                with Image.open(paths[key]) as img:
                    dims[key] = {"width": img.width, "height": img.height}
            except Exception:
                dims[key] = None
        else:
            dims[key] = None
    return dims


# ── Diff generation ──────────────────────────────────────────────────────────


def _ensure_same_size(img_a: Image.Image, img_b: Image.Image) -> tuple:
    """Resize both images to the same dimensions and ensure matching modes.

    Strategy: use the SMALLER width as the target (the viewport/actual width is
    the reference). Scale any wider image down to that width, preserving aspect
    ratio. Then pad the shorter image's height with white so both have the same
    final dimensions.
    """
    mode = img_a.mode
    if img_b.mode != mode:
        img_b = img_b.convert(mode)

    target_w = min(img_a.width, img_b.width)

    # Scale images to target width if needed (preserve aspect ratio)
    if img_a.width != target_w:
        ratio = target_w / img_a.width
        img_a = img_a.resize((target_w, round(img_a.height * ratio)), Image.LANCZOS)
    if img_b.width != target_w:
        ratio = target_w / img_b.width
        img_b = img_b.resize((target_w, round(img_b.height * ratio)), Image.LANCZOS)

    # Pad heights to match (white fill at the bottom of the shorter image)
    target_h = max(img_a.height, img_b.height)
    fill = (255, 255, 255, 255) if "A" in mode else (255, 255, 255) if mode == "RGB" else 255
    if img_a.height != target_h:
        canvas = Image.new(mode, (target_w, target_h), fill)
        canvas.paste(img_a, (0, 0))
        img_a = canvas
    if img_b.height != target_h:
        canvas = Image.new(mode, (target_w, target_h), fill)
        canvas.paste(img_b, (0, 0))
        img_b = canvas

    return img_a, img_b


def _apply_ignore_regions(img: Image.Image, regions: list[dict]) -> Image.Image:
    """Fill ignore regions with solid grey so they don't affect comparison."""
    if not regions:
        return img
    draw = ImageDraw.Draw(img)
    for r in regions:
        x1 = int(r.get("x", 0))
        y1 = int(r.get("y", 0))
        x2 = x1 + int(r.get("width", 0))
        y2 = y1 + int(r.get("height", 0))
        draw.rectangle([x1, y1, x2, y2], fill=(128, 128, 128, 255))
    return img


def _image_to_b64(img: Image.Image, fmt: str = "PNG") -> str:
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return base64.b64encode(buf.getvalue()).decode()


def _image_to_bytes(img: Image.Image, fmt: str = "PNG") -> bytes:
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


# ── Match level: Strict (pixel-perfect) ──────────────────────────────────────


def _strict_diff(expected: Image.Image, actual: Image.Image) -> dict:
    """Pixel-perfect diff with statistics."""
    exp_rgb = expected.convert("RGB")
    act_rgb = actual.convert("RGB")
    diff = ImageChops.difference(exp_rgb, act_rgb)

    # Convert diff to grayscale to count changed pixels efficiently
    diff_gray = diff.convert("L")
    histogram = diff_gray.histogram()
    total = diff_gray.width * diff_gray.height
    # Pixel value 0 = identical, >0 = changed
    unchanged = histogram[0]
    changed = total - unchanged
    match_pct = round((1 - changed / max(total, 1)) * 100, 2)

    # Create highlighted diff: red overlay on changed pixels
    # Use the diff as a mask: threshold to binary, then composite red overlay
    mask = diff_gray.point(lambda p: 140 if p > 0 else 0)  # alpha channel
    red_overlay = Image.new("RGBA", expected.size, (255, 0, 80, 0))
    red_fill = Image.new("RGBA", expected.size, (255, 0, 80, 140))
    red_overlay.paste(red_fill, mask=mask)

    highlighted = actual.copy().convert("RGBA")
    highlighted = Image.alpha_composite(highlighted, red_overlay)

    return {
        "matchPercentage": match_pct,
        "changedPixels": changed,
        "totalPixels": total,
        "diffImage": _image_to_b64(highlighted),
    }


# ── Match level: Layout (structural comparison) ──────────────────────────────


def _layout_diff(expected: Image.Image, actual: Image.Image) -> dict:
    """
    Layout comparison — blur both images heavily to remove text/detail,
    then compare structural shapes only.
    """
    exp_blur = expected.convert("L").filter(ImageFilter.GaussianBlur(radius=8))
    act_blur = actual.convert("L").filter(ImageFilter.GaussianBlur(radius=8))

    diff = ImageChops.difference(exp_blur, act_blur)
    histogram = diff.histogram()
    total = diff.width * diff.height
    # Threshold: pixel value > 20 counts as structural difference
    changed = sum(histogram[i] for i in range(21, 256))
    match_pct = round((1 - changed / max(total, 1)) * 100, 2)

    # Threshold and colorize: red channel from diff intensity
    thresholded = diff.point(lambda p: min(255, p * 3) if p > 20 else 0)
    zeros = Image.new("L", diff.size, 0)
    layout_vis = Image.merge("RGB", (thresholded, zeros, zeros))

    return {
        "matchPercentage": match_pct,
        "changedPixels": changed,
        "totalPixels": total,
        "diffImage": _image_to_b64(layout_vis),
        "mode": "layout",
    }


# ── Match level: Content (edge-based comparison) ─────────────────────────────


def _content_diff(expected: Image.Image, actual: Image.Image) -> dict:
    """
    Content comparison — use edge detection to compare text and content shapes,
    ignoring colors and backgrounds.
    """
    exp_edges = expected.convert("L").filter(ImageFilter.FIND_EDGES)
    act_edges = actual.convert("L").filter(ImageFilter.FIND_EDGES)

    diff = ImageChops.difference(exp_edges, act_edges)
    histogram = diff.histogram()
    total = diff.width * diff.height
    changed = sum(histogram[i] for i in range(31, 256))
    match_pct = round((1 - changed / max(total, 1)) * 100, 2)

    # Colorize: blue channel from diff intensity
    thresholded = diff.point(lambda p: 255 if p > 30 else 0)
    zeros = Image.new("L", diff.size, 0)
    blue_partial = diff.point(lambda p: 100 if p > 30 else 0)
    content_vis = Image.merge("RGB", (zeros, blue_partial, thresholded))

    return {
        "matchPercentage": match_pct,
        "changedPixels": changed,
        "totalPixels": total,
        "diffImage": _image_to_b64(content_vis),
        "mode": "content",
    }


# ── Onion skin (alpha blend) ─────────────────────────────────────────────────


def generate_onion_skin(run_id: str, opacity: float = 0.5, ignore_regions: Optional[list] = None) -> Optional[str]:
    """Blend expected and actual with variable opacity for onion-skin view."""
    paths = find_screenshots(run_id)
    exp_path = paths.get("expected") or paths.get("baseline_png")
    act_path = paths.get("actual")
    if not exp_path or not act_path:
        return None

    exp = Image.open(exp_path).convert("RGBA")
    act = Image.open(act_path).convert("RGBA")
    exp, act = _ensure_same_size(exp, act)

    if ignore_regions:
        exp = _apply_ignore_regions(exp, ignore_regions)
        act = _apply_ignore_regions(act, ignore_regions)

    blended = Image.blend(exp, act, alpha=opacity)
    return _image_to_b64(blended)


# ── Heatmap ──────────────────────────────────────────────────────────────────


def generate_heatmap(run_id: str, ignore_regions: Optional[list] = None) -> Optional[str]:
    """Generate a heatmap showing change intensity across the image."""
    paths = find_screenshots(run_id)
    exp_path = paths.get("expected") or paths.get("baseline_png")
    act_path = paths.get("actual")
    if not exp_path or not act_path:
        return None

    exp = Image.open(exp_path).convert("RGB")
    act = Image.open(act_path).convert("RGB")
    exp, act = _ensure_same_size(exp, act)

    if ignore_regions:
        exp = _apply_ignore_regions(exp.convert("RGBA"), ignore_regions).convert("RGB")
        act = _apply_ignore_regions(act.convert("RGBA"), ignore_regions).convert("RGB")

    diff = ImageChops.difference(exp, act).convert("L")
    # Apply gaussian blur for smooth heatmap
    diff = diff.filter(ImageFilter.GaussianBlur(radius=5))

    # Colorize using Pillow point() — map grayscale intensity to green→yellow→red
    # Red channel: ramps up with intensity
    r_channel = diff.point(lambda p: min(255, int(p * 2)) if p > 10 else 0)
    # Green channel: high for low intensity, drops for high intensity
    g_channel = diff.point(lambda p: max(0, 255 - int(p * 2)) if p > 10 else 0)
    # Blue channel: none
    b_channel = Image.new("L", diff.size, 0)
    # Alpha: proportional to intensity, capped
    a_channel = diff.point(lambda p: min(int(p * 1.5), 200) if p > 10 else 0)

    heatmap = Image.merge("RGBA", (r_channel, g_channel, b_channel, a_channel))

    # Composite over faded actual
    base = act.convert("RGBA")
    faded = Image.blend(base, Image.new("RGBA", base.size, (255, 255, 255, 200)), alpha=0.6)
    result = Image.alpha_composite(faded, heatmap)
    return _image_to_b64(result)


# ── Full comparison ──────────────────────────────────────────────────────────


def run_comparison(
    run_id: str,
    match_level: str = "strict",
    ignore_regions: Optional[list] = None,
) -> dict:
    """
    Run a full comparison at the specified match level.
    Returns comparison results with diff image, stats, and metadata.
    """
    paths = find_screenshots(run_id)
    exp_path = paths.get("expected") or paths.get("baseline_png")
    act_path = paths.get("actual")

    if not exp_path or not Path(exp_path).exists():
        return {"error": "expected_not_found", "message": "Expected (Figma) screenshot not found"}
    if not act_path or not Path(act_path).exists():
        return {"error": "actual_not_found", "message": "Actual (live site) screenshot not found"}

    exp = Image.open(exp_path).convert("RGBA")
    act = Image.open(act_path).convert("RGBA")
    exp, act = _ensure_same_size(exp, act)

    if ignore_regions:
        exp = _apply_ignore_regions(exp, ignore_regions)
        act = _apply_ignore_regions(act, ignore_regions)

    # Run the diff at the chosen match level
    if match_level == "layout":
        diff_result = _layout_diff(exp, act)
    elif match_level == "content":
        diff_result = _content_diff(exp, act)
    else:
        diff_result = _strict_diff(exp, act)

    # Generate supplementary views
    onion_skin = generate_onion_skin(run_id, 0.5, ignore_regions)
    heatmap = generate_heatmap(run_id, ignore_regions)

    # Compute file hashes for cache busting
    exp_hash = hashlib.md5(Path(exp_path).read_bytes()).hexdigest()[:8]
    act_hash = hashlib.md5(Path(act_path).read_bytes()).hexdigest()[:8]

    return {
        "error": None,
        "runId": run_id,
        "matchLevel": match_level,
        "result": {
            "matchPercentage": diff_result["matchPercentage"],
            "changedPixels": diff_result["changedPixels"],
            "totalPixels": diff_result["totalPixels"],
            "status": "pass" if diff_result["matchPercentage"] >= 99.5 else
                      "warn" if diff_result["matchPercentage"] >= 95.0 else "fail",
        },
        "images": {
            "expected": f"/api/comparison/{run_id}/image/expected?h={exp_hash}",
            "actual": f"/api/comparison/{run_id}/image/actual?h={act_hash}",
            "diff": diff_result.get("diffImage"),
            "onionSkin": onion_skin,
            "heatmap": heatmap,
        },
        "dimensions": {
            "width": exp.width,
            "height": exp.height,
        },
        "ignoreRegions": ignore_regions or [],
    }


# ── Ignore Region persistence ────────────────────────────────────────────────

IGNORE_REGIONS_DIR = STORAGE_DIR / "ignore_regions"


def _page_key(file_key: str, node_id: str) -> str:
    safe_node = node_id.replace(":", "_").replace("%3A", "_")
    return f"{file_key}__{safe_node}"


def get_ignore_regions(file_key: str, node_id: str) -> list[dict]:
    """Load saved ignore regions for a Figma page."""
    IGNORE_REGIONS_DIR.mkdir(parents=True, exist_ok=True)
    f = IGNORE_REGIONS_DIR / f"{_page_key(file_key, node_id)}.json"
    if f.exists():
        try:
            return json.loads(f.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            return []
    return []


def save_ignore_regions(file_key: str, node_id: str, regions: list[dict]) -> list[dict]:
    """Save (replace) ignore regions for a Figma page."""
    IGNORE_REGIONS_DIR.mkdir(parents=True, exist_ok=True)
    f = IGNORE_REGIONS_DIR / f"{_page_key(file_key, node_id)}.json"
    f.write_text(json.dumps(regions, indent=2), encoding="utf-8")
    return regions


def add_ignore_region(file_key: str, node_id: str, region: dict) -> list[dict]:
    """Append a single ignore region."""
    regions = get_ignore_regions(file_key, node_id)
    region["id"] = f"ir_{len(regions) + 1}_{hashlib.md5(json.dumps(region).encode()).hexdigest()[:6]}"
    regions.append(region)
    return save_ignore_regions(file_key, node_id, regions)


def remove_ignore_region(file_key: str, node_id: str, region_id: str) -> list[dict]:
    """Remove an ignore region by ID."""
    regions = get_ignore_regions(file_key, node_id)
    regions = [r for r in regions if r.get("id") != region_id]
    return save_ignore_regions(file_key, node_id, regions)
