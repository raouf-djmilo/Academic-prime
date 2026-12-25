# Universal 3pc Collectible Theme Safe-Zone Blueprint (v2.0 — Revision 30.2)

Every collectible `3pc` bundle in **Premium Academic** MUST conform to Discord-grade `2.5D Painterly` production standards (`scripts/theme_blueprint.json`) and pass `python scripts/validate_theme_bundle.py <bundle_id>` with **`SAFE_ZONE_COLLISION: 0.0%`** and **`GREEN_HALO: 0.0%`** before deployment.

## 1. Mandatory Art & Pipeline Rules

1. **`ART_DIRECTION = 2.5D Painterly Game-Art`:** Thick, tangible, brush-shaded volumes (lush leaves, plush velvet ribbons, sculpted charms, soft rim lighting). **Never** thin metallic wireframe filigree. Use **smart asymmetry** (e.g., ribbon bow + medallion at 7–8 o'clock) rather than mechanical symmetry.
2. **`NO_SQUASH`:** Never squash or stretch artwork vertically to fit a strip. Generate `card_crown.png` in its natural panoramic arch aspect (`800×180` or `800×200`) and mount it **perched over the top rounded edge (`overflow: visible`, `-top-4`)**.
3. **`NO_GREEN_CHROMA`:** Never use `#00FF00` green-screen chroma-keying (causes green halos on gold/silver edges). Generate on **pure flat solid `#FFFFFF` white** and apply edge-aware flood-fill + color-decontamination alpha matting (or neural matting via `rembg`/`birefnet`).
4. **`PERCH_AND_SHADOW` (No `1px` Box Trap):** **Zero** thin yellow/gold wireframe borders around cards or nameplates. Cards are sleek **borderless dark matte surfaces**; `card_crown.png` sits above the top edge with a **realistic contact `drop-shadow(0 8px 14px rgba(0,0,0,0.68))`**.
5. **`BORDERLESS_NAMEPLATE`:** Zero top/bottom accent lines. Smooth dark gradient on left (`0%..46%`) for crisp white names, **hero art in center-right (`46%..76%`)** visible *before* the action button, dissolving smoothly behind the button (`78%..100%`).
6. **`MICRO_FX`:** Subtle lightweight CSS GPU twinkle + entrance shimmer (`< 2 KB`) inside previews — zero heavy videos.

## 2. Geometry Contract (`scripts/theme_blueprint.json`)

* **Share Cards (`800 × 420 px`):**
  * `innerCardBox`: `x=44, y=64, w=712, h=330, rx=30` (borderless dark surface).
  * `headerSafeZone`: `X: 60..740, Y: 74..128px` (**100% protected**).
  * `footerSafeZone`: `X: 54..746, Y: 332..386px` (**100% protected**).
* **Top Crown Garland (`card_crown.png`):** `800×420` (or panoramic `800×180` placed at `y=0`), hugging top edge `Y: 0..64px` and outer corners only.
* **Avatar Decoration (`avatar_deco.png`):** `256×256` RGBA, hollow center `R_inner=86px` (`alpha == 0`), active art ring `86..126px`, **zero green halo**.
* **Nameplate (`nameplate.png`):** `600×120` borderless RGB/RGBA.

## 3. Validator CLI

```bash
python scripts/validate_theme_bundle.py royal_gold_crest
```
