# Shamsu API Marketplace

AI-powered API marketplace with wallet/token system, Chrome extension frontend, and Express backend.

## Architecture

```
shamsu-api-marketplace/
├── backend/           # Express.js server (port 5000)
│   ├── server.js      # All routes, DB, LLM orchestration
│   ├── middleware/
│   │   └── auth.js    # Firebase JWT decoding middleware
│   ├── data/
│   │   └── database.json  # Flat-file JSON DB
│   ├── .env           # API keys (OpenRouter, Groq, Gemini)
│   └── package.json
├── extension/         # Chrome extension (V3)
│   ├── manifest.json
│   ├── popup/
│   │   ├── popup.html # Main extension UI
│   │   ├── popup.js   # All extension logic
│   │   └── popup.css  # Styles (dark theme + golden paid-theme)
│   └── icons/
└── README.md
```

## Setup

### Backend
```bash
cd backend
npm install
# Create .env with:
#   OPENROUTER_API_KEY=...
#   GROQ_API_KEY=...
#   GEMINI_API_KEY=...
#   FIREBASE_SERVICE_ACCOUNT_KEY=... (optional, for verifyToken in auth middleware)
node server.js
# Runs on http://localhost:5000
```

### Extension
1. Go to `chrome://extensions/`
2. Enable "Developer mode"
3. "Load unpacked" → select `extension/` folder
4. Extension popup appears in toolbar (520x730px)

### Database
`backend/data/database.json` — flat-file JSON with keys:
- `users` — legacy, not used (Firebase auth instead)
- `customApis` — array of API objects
- `wallets` — `{ userId: { tokens, usedGenerations } }`
- `apiKeys` — legacy proxy keys
- `marketplace` — legacy, not used
- `notifications` — `{ userId: [notification objects] }`

## Key Design Decisions

- **No popup windows** — all errors/interactions inline (no `alert`, `confirm`, `prompt`)
- **Golden/rose gold theme** for paid mode (`body.paid-theme` CSS class)
- **Dark theme** default for free mode
- **LLM fallback chain**: OpenRouter → Groq → Gemini (all defined in .env)
- **Extension communicates** with `localhost:5000` backend
- **Windows orphan process fix** — connection tracking, force-exit timeout, stdin close detection

## Backend API Routes

### Auth
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/status` | No | Health check |
| POST | `/api/auth/register` | No | Legacy registration |
| POST | `/api/auth/login` | No | Legacy login |

### Wallet/Tokens
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/wallet` | Yes | Get wallet balance + usedGenerations |
| POST | `/api/v1/wallet/add` | Yes | Add 500 tokens (validates txnId >= 8 chars) |

### API Deployment
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/v1/apis/deploy` | Yes | Deploy custom API (costs 5 tokens paid / counts trial) |
| GET | `/api/v1/my-apis` | Yes | List user's APIs |
| DELETE | `/api/v1/apis/:endpointId` | Yes | Delete own API |
| PATCH | `/api/v1/apis/:endpointId` | Yes | Update isPublic/price (sell/remove listing) |
| GET | `/api/v1/execute/:endpointId` | No | Execute an API (LLM call with text input) |

### AI Generation
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/api/v1/apis/describe` | No | Generate multiple-choice questions from description |
| POST | `/api/v1/apis/generate` | No | Generate API config from description + answers |

### Marketplace
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/marketplace` | No | List public APIs (isPublic === true) |
| POST | `/api/v1/marketplace/buy` | Yes | Buy API (deducts tokens, transfers ownership) |

### Notifications
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/notifications` | Yes | Get user's notifications |
| POST | `/api/v1/notifications/read` | Yes | Mark notifications as read |

### Proxy / Other
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/api/v1/translate` | Key | Translation proxy |
| GET | `/api/v1/weather` | No | Weather API proxy |

## Token System

- **Cost**: 5 tokens per deploy (both AI-generated and manual)
- **Top-up**: 500 tokens per 500 BDT (validated via txnId)
- **Trial**: 5 free API generations, tracked via `wallet.usedGenerations` + `chrome.storage.local.apisGenerated`
- **Marketplace buy**: API price in tokens, deducted from buyer, credited to seller
- **Notification on deploy**: "Your API \"X\" has been added to your wallet"
- **Notification on sale**: "Your API \"X\" has been sold" (seller) / "You bought an API named \"X\"" (buyer)

## Extension UI Structure

```
#app (520x730, flex column)
├── #auth-section         # Login/Signup form
│   ├── email input
│   ├── password input
│   ├── Login button
│   └── Sign Up button
│
└── #dashboard-section    # Main dashboard (flex column, flex:1)
    ├── .topbar            # Tier toggle, account info, bell, wallet, trial count, logout
    │   ├── .tier-toggle   # Free / Paid buttons
    │   ├── .account-info  # Email + UID (hover expands)
    │   ├── #notification-btn  # Bell icon with unread badge
    │   ├── #wallet-display    # Token balance (paid only)
    │   ├── #trial-count       # "X/5 APIs used" (trial only)
    │   └── #logout-btn
    ├── #notification-panel # Dropdown notification list (absolute positioned)
    ├── .tab-nav           # Generate an API | Marketplace | My API Wallet
    └── .dashboard-scroll  # Scroll container (overflow-y:auto, block)
        ├── #tab-generate      # AI generator card + builder form
        │   ├── #ai-generator-card
        │   └── #api-builder-form
        ├── #tab-marketplace   # Public API cards with sandbox + buy
        │   └── #public-market-feed
        └── #tab-wallet        # Wallet info + deployed APIs list
            ├── #wallet-topup
            ├── #trial-info
            └── #my-custom-apis
                └── #deployed-list
```

## Key Extension Features

### Login Flow
1. User enters email + password (Firebase Auth REST API)
2. `idToken`, `localId`, `email` stored in `chrome.storage.local`
3. `userTier` set to `'trial'` on first login → dashboard shown directly
4. No subscription page — user lands directly on dashboard

### Dashboard Tabs
- **Generate an API** — Describe API in plain English → AI generates config → deploy
- **Marketplace** — Browse public APIs, test 2x free, buy with tokens
- **My API Wallet** — View deployed APIs, sell/remove listings, sandbox tester, top up tokens

### Marketplace Cards
Each card shows:
- API name (accent color), price in tokens
- Owner UID (truncated `abc12345...`)
- API rules snippet (italic, truncated)
- Free sandbox tester (2 tests tracked via `localStorage["freeTest_{userId}_{apiId}"]`)
- Buy button (deducts tokens, transfers ownership, sends notifications)

### Selling an API
1. Go to My API Wallet
2. Click "Sell" → inline panel opens (no popup)
3. Enter price in tokens, check agreement → "List on Marketplace"
4. Card gets "On Market" badge
5. Click "Remove" to delist

### Deleting an API
1. Click trash icon → inline delete confirmation panel (no popup)
2. "Delete [name]? This cannot be undone." — Cancel or Delete

### Notifications
- Bell icon in topbar with red unread badge
- Dropdown panel with "Mark all read" button
- Notification types:
  - `deploy` — "Your API \"X\" has been added to your wallet"
  - `sold` — "Your API \"X\" has been sold"
  - `bought` — "You bought an API named \"X\""
- Click individual notification to mark read
- Click outside panel to close

### Tier Toggle (Free/Paid)
- **Free**: Shows trial progress (5 dots), wallet hidden, topup hidden
- **Paid**: Shows token balance, topup form, golden theme applied via `body.paid-theme`
- Toggle stores `userTier` in `chrome.storage.local`
- Deploy checks tier: paid deducts 5 tokens, trial increments counter

### Wallet / Top Up
- Send 500 BDT to bKash number → enter TxnID → get 500 tokens
- Token cost for deploy: 5 tokens
- Token cost for marketplace buy: API price in tokens

## Scroll Architecture
- `#dashboard-section` — `overflow: hidden; position: relative`
- `.dashboard-scroll` — `overflow-y: auto; padding: 16px 16px 0; flex: 1; min-height: 0` (block container)
- `.tab-content.active` — `display: flex; flex-direction: column; gap: 16px` (content-driven height)
- `::after` spacer on `.dashboard-scroll` (16px) ensures bottom padding is reachable
- Scrollbar: 6px wide, visible thumb + track, Firefox support via `scrollbar-width: thin`

## CSS Architecture
- `:root` — dark theme CSS variables
- `body.paid-theme` — overrides variables with golden/rose gold palette
- Key variables: `--bg-primary`, `--bg-secondary`, `--accent`, `--border`, `--tier-color`, `--scroll-thumb`
- No framework — vanilla CSS only

## .env Template
```
OPENROUTER_API_KEY=sk-or-v1-...
GROQ_API_KEY=gsk_...
GEMINI_API_KEY=AIza...
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account",...}
```

## Common Commands

```bash
# Start backend
cd backend && node server.js

# Restart after changes
# Kill old process (check port 5000), then re-run

# Reload extension
# Go to chrome://extensions/ → click refresh icon on the extension
```

## Important Gotchas
- Port is 5000 (not 5100, not 3000)
- Server must be restarted after code changes
- Extension must be reloaded after extension code changes (`chrome://extensions/`)
- `authMiddleware` decodes Firebase JWT from `Authorization: Bearer` header
- Some routes also accept `X-User-Id` header as fallback
- CORS is wide open (default `cors()` middleware)
- `database.json` is flat-file — no migrations, backup recommended
- `-moz-appearance: textfield` + `::-webkit-inner-spin-button` hide number spinners globally
