# VaultLink v0.1 — Obsidian Vault Design System (`UI_SYSTEM.md`)

> **Design North Star:** Swiss Fintech precision meets Linear & Stripe Checkout restraint. Every pixel communicates cryptographic finality, instant UPI speed, and high-trust custody transparency.

---

## 1. Strict Prohibitions (Zero-Tolerance Craft Rules)

1. **NO generic AI gradients** — strictly zero purple, indigo, violet, or multi-stop SaaS mesh backgrounds.
2. **NO neon glow slop** — no blurred outer box-shadows or glowing borders. Depth is achieved strictly through surface elevation (`#09090B` → `#111113` → `#18181B`) and crisp `1px` hairlines.
3. **NO raw emojis** — never use Unicode emojis (`🔒`, `⚡`, `🎉`, `⚠️`) anywhere in UI chrome, badges, headings, or copy. Use `lucide-react` icons exclusively.
4. **NO cluttered cards** — generous negative space, strict 8px spacing rhythm, single clear hierarchy per surface.
5. **NO pre-payment URL leakage** — never render full `target_url` in DOM, RSC props, or metadata before `status === 'PAID'`. Always show `Locked · {destination_domain}` prior to payment.

---

## 2. Color Palette — "Obsidian Vault"

| Token | Hex / Value | Usage |
| :--- | :--- | :--- |
| `--vl-canvas` | `#09090B` | Global viewport background (deep matte obsidian) |
| `--vl-surface` | `#111113` | Primary elevated cards, paywall vault, digital receipt pass |
| `--vl-well` | `#18181B` | Inputs, recessed code/URL wells, QR housing contrast border, secondary pills |
| `--vl-border` | `rgba(255, 255, 255, 0.08)` | Default `1px` crisp structural hairlines and horizontal dividers |
| `--vl-border-hover` | `rgba(255, 255, 255, 0.16)` | Interactive hover borders and active input rings |
| `--vl-text-primary` | `#FAFAFA` | Primary headings, active values, primary button text on dark |
| `--vl-text-secondary` | `#A1A1AA` | Sublines, descriptions, form labels, secondary metadata |
| `--vl-text-muted` | `#71717A` | Captions, disclaimers, inactive placeholders, subtle separators |
| `--vl-emerald` | `#10B981` | **Money & Verified Accent** — used sparingly for unlock CTAs, `VERIFIED PAID` badges, copy-success checks, and paid states |
| `--vl-emerald-hover` | `#059669` | Hover state for primary emerald actions |
| `--vl-amber` | `#F59E0B` | **Precaution Accent** — used exclusively for the Copy-and-Redirect precaution banner in the unlock modal |
| `--vl-danger` | `#EF4444` | Validation errors and failed/expired payment states only |

### Ambient Lighting Rule
- Behind the centerpiece Vault card (on `/`, `/[slug]`, and `/r/[order_code]`), use a single subtle top radial ambient light:
  ```css
  background: radial-gradient(600px circle at 50% 0%, rgba(16, 185, 129, 0.06), transparent 70%);
  ```
- Never exceed `6%` opacity on ambient light layers.

---

## 3. Typography System

Loaded via `next/font/google`:

1. **Display / Headings — `Plus Jakarta Sans`**
   - Weights: `500`, `600`, `700`
   - Tracking: `tracking-[-0.03em]` on all headings (`h1`, `h2`, `h3`)
   - CSS Variable: `--font-display`
2. **UI Body — `Inter`**
   - Weights: `400`, `500`, `600`
   - Default body text, descriptions, labels, buttons
   - CSS Variable: `--font-sans`
3. **Technical / Financial Monospace — `JetBrains Mono`**
   - Weights: `400`, `500`, `600`
   - **Mandatory `font-variant-numeric: tabular-nums` (`tabular-nums`)**
   - **Strictly enforced for:**
     - ALL rupee prices & paise breakdowns (`₹49.00`, `₹49.01`, `-₹3.92`)
     - ALL short URLs (`vaultlink.in/x9k2m1`) and revealed target URLs
     - ALL Order IDs / codes (`VL-8F3K9A`)
     - ALL 12-digit UTR references (`412345678901`)
     - ALL countdown timers (`04:59`)

---

## 4. Layout & 8px Spatial Grid

- All spacing derives from multiples of `8px` (`8px`, `16px`, `24px`, `32px`, `40px`, `48px`, `64px`; micro-gaps `4px` / `12px` permitted strictly inside compact badges/inline controls).
- **Border Radius Scale:**
  - Outer cards / Vault containers: `16px` (`rounded-2xl`)
  - Inner wells / QR container / input fields / buttons: `10px` (`rounded-[10px]`) or `12px` (`rounded-xl`)
  - Status pills / masked domain badges: `9999px` (`rounded-full`)
- **Hairline Dividers:** `border-t border-white/[0.08]` separating logical card sections (header → domain lock → price ledger → payment action).
- **Mobile-First Ergonomics:**
  - Flagship paywall (`/[slug]`) and Receipt (`/r/[order_code]`) constrain cleanly to `max-w-[440px]` centered with `16px` outer gutter on mobile, keeping primary UPI tap targets `>= 48px` height (`h-12`) for effortless thumb reach.
  - Seller workbench (`/create`) uses a balanced `12-column` / `2-column` split (`lg:grid-cols-12`, 7 cols form / 5 cols live phone preview) collapsing cleanly to single-column stacked on mobile.

---

## 5. Iconography & Micro-Interactions

### Icon Rules
- Library: **`lucide-react`** exclusively.
- Stroke width: **`strokeWidth={1.5}`** across all icons (never default 2px heavy strokes unless rendered inside tiny 12px micro-indicators, prefer uniform `1.5`).
- Standard sizes: `14px` (inline badge/copy), `16px` (buttons/inputs), `20px` (card headers).

### Tactile Feedback & State Transitions
- **Buttons:** Every clickable button must include `active:scale-[0.98] transition-all duration-150`.
- **Primary Emerald CTA:**
  - Background: `#10B981`, Text: `#041E14` or `#09090B` (high-contrast dark obsidian text on electric emerald for >7:1 AAA legibility) — `font-semibold`.
- **Secondary / Ghost Button:**
  - Background: `#18181B`, Border: `1px solid rgba(255,255,255,0.08)`, Hover Border: `rgba(255,255,255,0.16)`, Text: `#FAFAFA`.
- **Copy-to-Clipboard State Flip:**
  - Default: `Copy` icon (`14px`, `#A1A1AA`) + `"Copy"`
  - Copied (2000ms): `Check` icon (`14px`, `#10B981`) + `"Copied"` with subtle emerald border tint `border-emerald-500/30 bg-emerald-500/10 text-emerald-400`.
- **Paywall State Machine:**
  - `LOCKED` (Active QR + UPI Deep Link + Live Poller) → `VERIFYING` (Spinner / pulse while UTR or bank relay confirms) → `UNLOCKED` (Smooth fade/scale entrance into Copy-and-Redirect Precaution Modal).

---

## 6. Screen Architecture Enforcement (v0.1 — 4 Routes Only)

1. **`/` (Landing & Interactive Mini-Demo):**
   - Single crisp headline + 1 concise subline + 1 primary emerald CTA to `/create`.
   - Interactive live Vault mini-demo showing Locked → Verifying → Unlocked transition + Amber Precaution preview.
2. **`/create` (Seller Workbench):**
   - Left: Target URL (`https://` validated), Title, optional 1-line Description, Price (₹) + presets (`₹19`, `₹49`, `₹99`, `₹199`), `Pass 3% buyer fee to buyer` toggle + live `tabular-nums` Seller Net ledger (`8.0%` direct fee: `7%` VaultLink + `1%` AvighnaLink), Seller AvighnaLink ID / Handle.
   - Right: Live Figma-style mobile device preview mirroring `/[slug]`.
   - Success State: Generated link card with instant Copy and Open Preview actions.
3. **`/[slug]` (Flagship Vault Paywall):**
   - Lock header, Title, Description, masked pill `Locked · {destination_domain}`, price breakdown.
   - Single-Scan UPI QR (`#FAFAFA` crisp quiet-zone frame inside `#18181B` well so every UPI camera scans reliably in dark mode!), `Pay via UPI App` intent button, exact `tabular-nums` amount, live status poller, collapsible **Submit 12-digit UTR** fallback, and clean Dev Fallback Simulator when AvighnaLink is offline/fallback.
   - Critical **Unlock Precaution Modal** on `PAID`: Amber precaution banner + revealed monospace URL + Copy Target Link + Open Link in New Tab + Permanent Receipt (`/r/[order_code]`) with Copy Receipt Link.
4. **`/r/[order_code]` (Persistent Digital Receipt Vault):**
   - Security pass aesthetic: `VERIFIED PAID` emerald pill, monospace `order_code`, timestamp, UTR reference, amount breakdown, `destination_domain`, and permanent **Copy Target Link** + **Open Destination** buttons.
