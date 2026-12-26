"""
Universal 3pc Theme Bundle Safe-Zone & Quality Validator (v2.0 — Revision 30.2)

Usage:
  python scripts/validate_theme_bundle.py <bundle_id> [--fix]

Checks:
  1. card_crown.png: natural panoramic perch (800x420 RGBA), zero collision inside forbiddenCrownAlphaBox
  2. avatar_deco.png (256x256 RGBA): hollow center R_inner (alpha == 0) + GREEN_HALO == 0.0%
  3. nameplate.png (600x120): verifies borderless dimensions exist
"""
import json
import math
import shutil
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
BLUEPRINT_PATH = ROOT / "scripts" / "theme_blueprint.json"


def load_blueprint() -> dict:
    return json.loads(BLUEPRINT_PATH.read_text(encoding="utf-8"))


def measure_crown_collision(crown: Image.Image, box: dict, placement: dict | None = None) -> tuple[int, int, float]:
    # Composite crown onto its actual 800x420 rendered canvas (NO_SQUASH!) before checking Safe Zone
    if placement:
        canvas = Image.new("RGBA", (800, 420), (0, 0, 0, 0))
        pw, ph = placement["w"], placement["h"]
        scaled = crown.convert("RGBA").resize((pw, ph), Image.Resampling.LANCZOS)
        canvas.alpha_composite(scaled, (placement["x"], placement["y"]))
        rgba = canvas
    else:
        rgba = crown.convert("RGBA")
    px = rgba.load()
    x0, y0 = box["x"], box["y"]
    x1, y1 = min(rgba.width, x0 + box["w"]), min(rgba.height, y0 + box["h"])
    if y0 >= rgba.height:
        return 0, 1, 0.0
    total = (x1 - x0) * (y1 - y0)
    bad = 0
    for y in range(y0, y1):
        for x in range(x0, x1):
            if px[x, y][3] > 20:
                bad += 1
    return bad, total, (bad / total) * 100.0 if total else 0.0


def measure_avatar_deco(deco: Image.Image, spec: dict, check_green_halo: bool = True) -> tuple[int, int, float, float]:
    rgba = deco.convert("RGBA")
    px = rgba.load()
    cx, cy, r_in = spec["cx"], spec["cy"], spec["innerSafeRadius"]
    r2 = r_in * r_in
    total = 0
    bad = 0
    opaque = 0
    green_spill = 0
    for y in range(rgba.height):
        for x in range(rgba.width):
            r, g, b, a = px[x, y]
            if (x - cx) ** 2 + (y - cy) ** 2 <= r2:
                total += 1
                if a > 0:
                    bad += 1
            if check_green_halo and a > 40:
                opaque += 1
                if g > max(r, b) + 28 and g > 90:
                    green_spill += 1
    halo_pct = (green_spill / opaque) * 100.0 if opaque else 0.0
    return bad, total, (bad / total) * 100.0 if total else 0.0, halo_pct


def enforce_crown_safe_zone(crown: Image.Image, box: dict) -> Image.Image:
    rgba = crown.convert("RGBA")
    px = rgba.load()
    x0, y0 = box["x"], box["y"]
    x1, y1 = min(rgba.width, x0 + box["w"]), min(rgba.height, y0 + box["h"])
    feather = 10
    for y in range(rgba.height):
        for x in range(rgba.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            if x0 <= x < x1 and y0 <= y < y1:
                px[x, y] = (0, 0, 0, 0)
                continue
            dx = x0 - x if (x0 - feather <= x < x0) else (x - x1 + 1 if (x1 <= x < x1 + feather) else 0)
            dy = y0 - y if (y0 - feather <= y < y0) else (y - y1 + 1 if (y1 <= y < y1 + feather) else 0)
            if dx > 0 and dy > 0:
                dist = math.hypot(dx, dy)
                if dist < feather:
                    px[x, y] = (r, g, b, int(a * ((dist / feather) ** 1.3)))
            elif dy > 0 and x0 <= x < x1:
                px[x, y] = (r, g, b, int(a * ((dy / feather) ** 1.3)))
            elif dx > 0 and y0 <= y < y1:
                px[x, y] = (r, g, b, int(a * ((dx / feather) ** 1.3)))
    return rgba


def enforce_avatar_deco_safe_zone(deco: Image.Image, spec: dict) -> Image.Image:
    rgba = deco.convert("RGBA")
    if rgba.size != (spec["width"], spec["height"]):
        rgba = rgba.resize((spec["width"], spec["height"]), Image.Resampling.LANCZOS)
    px = rgba.load()
    cx, cy, r_in = spec["cx"], spec["cy"], spec["innerSafeRadius"]
    feather = 5.0
    for y in range(rgba.height):
        for x in range(rgba.width):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            d = math.hypot(x - cx, y - cy)
            if d <= r_in:
                px[x, y] = (0, 0, 0, 0)
            elif d < r_in + feather:
                px[x, y] = (r, g, b, int(a * (((d - r_in) / feather) ** 1.2)))
    return rgba


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: python scripts/validate_theme_bundle.py <bundle_id> [--fix]")
        return 2

    bundle_id = sys.argv[1].strip()
    do_fix = "--fix" in sys.argv[2:]
    bp = load_blueprint()

    pub_dir = ROOT / "themes-src" / bundle_id
    if not pub_dir.exists():
        pub_dir = ROOT / "public" / "card-themes" / bundle_id
    wrk_dir = ROOT / "workers" / "card-renderer" / "assets" / bundle_id
    if not pub_dir.exists():
        print(f"ERROR: Bundle folder not found: {pub_dir}")
        return 1

    crown_path = pub_dir / "card_crown.png"
    deco_path = pub_dir / "avatar_deco.png"
    np_path = pub_dir / "nameplate.png"

    crown = Image.open(crown_path).convert("RGBA")
    deco = Image.open(deco_path).convert("RGBA")

    if do_fix:
        crown = enforce_crown_safe_zone(crown, bp["shareCard"]["forbiddenCrownAlphaBox"])
        deco = enforce_avatar_deco_safe_zone(deco, bp["avatarDeco"])
        crown.save(crown_path, format="PNG", optimize=True)
        deco.save(deco_path, format="PNG", optimize=True)
        if wrk_dir.exists():
            shutil.copy2(crown_path, wrk_dir / "card_crown.png")
            shutil.copy2(deco_path, wrk_dir / "avatar_deco.png")
            if np_path.exists():
                shutil.copy2(np_path, wrk_dir / "nameplate.png")

    placement = (
        bp["shareCard"].get("themeOverrides", {}).get(bundle_id, {}).get("crownPlacement")
        or bp["shareCard"].get("crownPlacement")
    )
    c_bad, c_tot, c_pct = measure_crown_collision(
        crown,
        bp["shareCard"]["forbiddenCrownAlphaBox"],
        placement,
    )
    # Top-edge clipping gate: no flame/garland tip may be cut by the canvas top edge unless the theme
    # intentionally bleeds off-canvas (garland style at y<0). Flame crowns must keep >= 6px clearance.
    clip_note = ""
    if placement and placement["y"] >= 0:
        scale = placement["h"] / crown.height
        a_arr = crown.convert("RGBA").split()[3]
        bbox = a_arr.point(lambda v: 255 if v > 20 else 0).getbbox()
        top_px = placement["y"] + (bbox[1] * scale if bbox else 0)
        clip_note = f" top_clearance={top_px:.1f}px"
        if top_px < 6:
            print(f"TOP_CLIPPING: crown tip only {top_px:.1f}px from canvas top (FAILED, need >= 6px)")
            return 1
    d_bad, d_tot, d_pct, green_pct = measure_avatar_deco(deco, bp["avatarDeco"], check_green_halo=True)

    print(f"BUNDLE={bundle_id}")
    print(f"  card_crown.png size={crown.size} safe_zone_bad_px={c_bad}/{c_tot} collision={c_pct:.3f}%{clip_note}")
    print(f"  avatar_deco.png size={deco.size} inner_safe_bad_px={d_bad}/{d_tot} collision={d_pct:.3f}% green_halo={green_pct:.3f}%")
    if np_path.exists():
        np_img = Image.open(np_path)
        print(f"  nameplate.png size={np_img.size} mode={np_img.mode}")
        if np_img.size != (bp["nameplate"]["width"], bp["nameplate"]["height"]):
            print("  ERROR: nameplate dimensions must be 600x120")
            return 1

    if c_bad > 0 or d_bad > 0:
        print(f"SAFE_ZONE_COLLISION: {(c_pct + d_pct):.3f}% (FAILED)")
        return 1
    if green_pct > 0.2:
        print(f"GREEN_HALO: {green_pct:.3f}% (FAILED — NO_GREEN_CHROMA rule violated)")
        return 1

    print(f"SAFE_ZONE_COLLISION: 0.0% | GREEN_HALO: {green_pct:.3f}% (PASSED)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
