# iOS PWA Support Design

## Intent & Why
Allow **Budget Master** to be installed onto an iPhone Home Screen via Safari so it launches full-screen like a native app, displays a crisp brand icon instead of a page screenshot, matches the iPhone status bar to the active theme, and keeps UI controls clear of the notch/Dynamic Island and Home Indicator.

## Goals, Non-Goals & Anti-Goals
- **Goals:**
  - Native-feeling iOS Home Screen installation (`display: "standalone"`, custom opaque PNG icons, proper title).
  - Status bar / browser chrome color synced with the user's selected theme (`emerald`, `carbon`, `alabaster`).
  - Safe-area layout support (`viewport-fit=cover` + `env(safe-area-inset-*)` + `scroll-padding-bottom`) on sticky header, mobile drawer sidebar, floating bottom nav, and Quick Add bottom sheet.
  - Clear iPhone installation instructions documented in `DEPLOYMENT.md`.
- **Non-Goals:**
  - No offline mode, offline balance viewing, or response caching.
  - No native iOS wrapper (Capacitor/Swift) or App Store distribution.
  - No Service Worker or automatic Android/Chrome install banner.
- **Anti-Goals:**
  - Never serve stale financial data or cache authenticated `/api/*` responses.
  - Never break existing desktop layout or existing theme switching.

## Constraints
- App is a Vite + React 19 SPA (`frontend/`) served statically by Express (`backend/server.js`) in production on port `5001`.
- Existing `frontend/public/logo.svg` has a transparent background; iOS renders transparency as black on Home Screen icons, so PNG icons must be composited onto an opaque brand background (`#0B130E`).
- Must work cleanly both over HTTPS (Cloudflare Tunnel) and local Wi-Fi HTTP without console errors.

## Approaches Considered
1. **Manifest + iOS Native PWA Setup (Selected):** Add `manifest.webmanifest`, generated opaque PNG icons (`180×180`, `192×192`, `512×512`, `512×512` maskable), iOS standalone meta tags, dynamic `theme-color` syncing, and safe-area CSS/layout updates. Zero new dependencies, zero cache-invalidation issues after `./update.sh`, and 100% native iOS Home Screen support.
2. **Manifest + Pass-Through Service Worker (Rejected):** Adds a network-only Service Worker and `no-cache` headers for `sw.js` solely to enable Chrome/Android install banners. Unnecessary complexity since the target is iPhone and offline support is explicitly excluded.

## Design Decisions
- **Icons (`frontend/public/icons/`):** Render from `frontend/public/logo.svg` onto `#0B130E` (emerald obsidian background) with comfortable padding:
  - `apple-touch-icon.png` (`180×180`, linked directly in `index.html`)
  - `icon-192.png` (`192×192`, `purpose: "any"`)
  - `icon-512.png` (`512×512`, `purpose: "any"`)
  - `icon-maskable-512.png` (`512×512`, extra safe-zone padding, `purpose: "maskable"`)
- **Web App Manifest (`frontend/public/manifest.webmanifest`):**
  - `name`: `"Budget Master"`, `short_name`: `"Budget Master"`, `start_url`: `"/"`, `scope`: `"/"`, `display`: `"standalone"`, `orientation`: `"portrait"`, `background_color`: `"#0B130E"`, `theme_color`: `"#050A07"`, referencing the PNG icons above.
- **HTML Head (`frontend/index.html`):**
  - Update viewport meta to `width=device-width, initial-scale=1.0, viewport-fit=cover`.
  - Add `<link rel="manifest" href="/manifest.webmanifest" />`.
  - Add `<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon.png" />`.
  - Add `<meta name="theme-color" content="#050A07" />`.
  - Add `<meta name="apple-mobile-web-app-capable" content="yes" />`, `<meta name="mobile-web-app-capable" content="yes" />`, `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />`, and `<meta name="apple-mobile-web-app-title" content="Budget Master" />`.
- **Dynamic Theme Color (`frontend/src/context/SettingsContext.jsx`):**
  - Map theme → status bar color matching `--brand-900` (header/panel background):
    - `emerald`: `#050A07`
    - `carbon`: `#090D16`
    - `alabaster`: `#D6D1C4`
  - Sync `<meta name="theme-color">` whenever `settings.theme` changes (fallback to `emerald`).
- **Safe-Area Layout & Touch Ergonomics (`frontend/src/index.css`, `frontend/src/App.jsx`, `frontend/src/components/QuickAddTransaction.jsx`):**
  - Top safe-area inset (`env(safe-area-inset-top, 0px)`) on `GlobalHeader` and mobile `Sidebar` so content sits cleanly below the status bar/Dynamic Island in `black-translucent` standalone mode.
  - Bottom safe-area inset (`env(safe-area-inset-bottom, 0px)`) on `MobileNav`, `Sidebar` footer, and `QuickAddTransaction` mobile modal sheet, plus left/right safe-area insets for landscape support.
  - Set `scroll-padding-bottom` on `html` so focused form fields never hide behind the fixed mobile bottom nav, and ensure main scroll container bottom padding accounts for the safe-area inset.
- **Documentation (`DEPLOYMENT.md`):**
  - Add an **Install on iPhone (PWA)** section with step-by-step Safari Add to Home Screen instructions.

## Left to the Builder
- Choose the cleanest local image-rendering method (e.g., `rsvg-convert`/`qlmanage`/headless script/sharp) to rasterize `logo.svg` into crisp PNG icons without adding permanent bloat to `package.json`.
- Verify `npm run build` succeeds, icons and manifest are emitted in `frontend/dist/`, and ESLint passes cleanly.
