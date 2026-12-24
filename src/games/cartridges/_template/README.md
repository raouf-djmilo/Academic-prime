# Adding a New Game Cartridge

1. Create `src/games/cartridges/<game-id>/manifest.ts` exporting `GameManifest`.
2. Set `loader: () => import('./index').then((m) => ({ default: m.MyGame }))` — never statically import game code into `registry.ts` or `GamesHub.tsx`.
3. Implement `src/games/cartridges/<game-id>/index.tsx` accepting `{ sdk }: GameCartridgeProps`.
4. Use `sdk.room.seed` for deterministic round parity across players.
5. For `three-3d` (Blender Draco/KTX2 `.glb`), cap `dpr <= 2` and register renderer/scene disposal with `sdk.registerCleanup(() => ...)`.
6. For `rust-wasm`, instantiate lazily via `WebAssembly.instantiateStreaming()` inside the cartridge and free memory inside `sdk.registerCleanup(...)`.
7. For `realtime-go`, connect via `sdk.transport.connectRealtime` when live and send final signed results back to `tgcloud`.
8. Call `sdk.onComplete({ score, timeMs, accuracyPct, missedWords })` to update isolated `game_profiles` (never IELTS Band).
9. Register the manifest in `src/games/core/registry.ts`.
