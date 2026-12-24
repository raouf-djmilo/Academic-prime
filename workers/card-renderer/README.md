# Premium Academic — Cloudflare Edge Card Renderer Worker

Renders sharp `800×420` **VS Room** and **Friend Invite** cards (`image/png` and `image/jpeg`) on Cloudflare Workers using Rust `@resvg/resvg-wasm` with bundled Inter TTF fonts, HMAC-SHA256 URL verification, strict Telegram-only SSRF avatar allowlisting, and Cloudflare Edge caching.

## Endpoints
- `GET /health` — Health & configuration check
- `GET /card.jpg?...&exp=<unix>&sig=<hmac>` — JPEG card (required by Telegram `InlineQueryResultPhoto` & `savePreparedInlineMessage`)
- `GET /card.png?...&exp=<unix>&sig=<hmac>` — PNG card (for Bot DM `sendPhoto` & previews)

## Deploy in 3 Commands

```bash
cd workers/card-renderer
npm install
npx wrangler login
npx wrangler secret put CARD_RENDER_SECRET
npm run deploy
```

Generate a strong 32-byte secret before running `wrangler secret put CARD_RENDER_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Then configure the **same** deployed Worker URL (`https://premium-academic-card-renderer.<your-subdomain>.workers.dev`) and `CARD_RENDER_SECRET` in `tgcloud`:

```bash
npx @tgcloud/cli run tasks/setCardRenderer '{"baseUrl":"https://premium-academic-card-renderer.<your-subdomain>.workers.dev","secret":"<SAME_SECRET>"}'
```
