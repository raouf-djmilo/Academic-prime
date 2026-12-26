# Universal Collectible Theme Safe-Zone Blueprint (v3.0 — Revision 30.3)

Every collectible theme bundle in **Premium Academic** MUST conform to Discord-grade `2.5D Painterly` production standards (`scripts/theme_blueprint.json`) and pass `python scripts/validate_theme_bundle.py <bundle_id>` with **`SAFE_ZONE_COLLISION: 0.0%`** and **`GREEN_HALO: 0.0%`** before deployment.

## 1. Mandatory Art & Pipeline Rules

1. **`ART_DIRECTION = 2.5D Painterly Game-Art`:** Thick, tangible, brush-shaded volumes (lush leaves, plush velvet ribbons, sculpted charms, soft rim lighting). **Never** thin metallic wireframe filigree. Use **smart asymmetry** (e.g., ribbon bow + medallion at 7–8 o'clock) rather than mechanical symmetry.
2. **`NO_SQUASH`:** Never squash or stretch artwork vertically to fit a strip. Generate `card_crown.png` in its natural panoramic arch aspect (`800×180` or `800×200`) and mount it **perched over the top rounded edge (`overflow: visible`, `-top-4`)**.
3. **`NO_GREEN_CHROMA`:** Never use `#00FF00` green-screen chroma-keying (causes green halos on gold/silver edges). Generate on **pure flat solid `#FFFFFF` white** and apply edge-aware flood-fill + color-decontamination alpha matting (or neural matting via `rembg`/`birefnet`).
4. **`PERCH_AND_SHADOW` (No `1px` Box Trap):** **Zero** thin yellow/gold wireframe borders around cards or nameplates. Cards are sleek **borderless dark matte surfaces**; `card_crown.png` sits above the top edge with a **soft contact shadow**.
5. **`BORDERLESS_NAMEPLATE`:** Zero top/bottom accent lines. Smooth dark gradient on left (`0%..46%`) for crisp white names, **hero art in center-right (`46%..76%`)** visible *before* the action button, dissolving smoothly behind the button (`78%..100%`). On share-card footers, apply a **bilateral smooth fade mask** so text on both left and right edges stays 100% readable.
6. **`MICRO_FX`:** Subtle lightweight CSS GPU twinkle + entrance shimmer (`< 2 KB`) inside previews — zero heavy videos.
7. **`CORNER_DROOP_CLEARANCE`:** Never place pills, room codes, or status text inside the top-left (`x < 110`) or top-right (`x > 690`) crown droop corners (`y: 48..148`).
8. **`WORKER_HARDENING` (Zero Half-Rendered / Slow Cards):**
   * **Pre-baked contact shadow:** Bake soft drop-shadows directly into Worker PNGs (`card_crown.png`, `avatar_deco.png`) — **zero runtime `<feDropShadow>` filters** inside `@resvg/resvg-wasm` (`0 ms` blur cost).
   * **8-bit RGBA quantization:** Quantize Worker PNGs (`FASTOCTREE` / `MEDIANCUT`) so total per-theme bundle stays `<= 100 KB`.
   * **JPEG `q=80` + explicit WASM `.free()`:** Always free `rendered` and `resvg` instances in `finally`, buffer full `Uint8Array` with exact `Content-Length` and `Accept-Ranges: none`, deduplicate concurrent renders via `inFlightRenders` (`singleflight`), strip `sig`/`exp` from Edge Cache keys after HMAC verification, and cap avatar fetches at `900 ms`.

## 2. Geometry Contract (`scripts/theme_blueprint.json`)

* **Share Cards (`800 × 420 px`, React `aspect-[40/21]` 1:1 parity):**
  * `innerCardBox`: `x=64, y=48, w=672, h=348, rx=30` (borderless dark surface).
  * `cornerDroopZones`: Left `{ x: 44, y: 48, w: 66, h: 100 }`, Right `{ x: 690, y: 48, w: 66, h: 100 }` (reserved for crown droop; **no text or pills**).
  * `headerSafeZone`: `X: 124..676, Y: 126..160px` (**100% protected**).
  * `footerSafeZone`: `X: 96..704, Y: 346..384px` (**100% protected**).
* **Base Card Layouts (Theme-Independent):**
  * **`Room VS Card`:** Centered `VoxDuel` + rule pill (zero corner pills), Host vs Open Seat center duel, footer `ROOM {CODE}` left + `+{REWARD} Coins` right over bilateral-faded nameplate.
  * **`Profile Share Card` (`Player ID Layout`):** Centered `PROFILE INVITE · {RANK}`, horizontal split (avatar + deco left; bold name, `@username`, and 3 real stat chips `Band ~X.X` · `{N} Coins` · `{N} XP` right), footer `Tap to view profile & challenge on VoxDuel` + `Add Friend` over bilateral-faded nameplate.
* **Top Crown Garland (`card_crown.png`):** Panoramic arch placed at `y=-18`, hugging top edge and outer corner droop zones only.
* **Avatar Decoration (`avatar_deco.png`):** `256×256` RGBA, hollow center `R_inner=84px` (`alpha == 0`), active art ring `84..126px`, **zero green halo**.
* **Nameplate (`nameplate.png`):** `600×120` borderless RGB/RGBA.

## 3. Validator CLI

```bash
python scripts/validate_theme_bundle.py royal_gold_crest
```
