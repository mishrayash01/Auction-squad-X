# Squad X — Sports Auction

**Developed by [Yash Mishra](https://portfolio-navy-chi-383nn8ane7.vercel.app)** · Developer & Product Engineer

Squad X is a real-time, multi-sport live player auction platform engineered to run fast, fair, multi-device player drafts in the browser with zero dedicated backend server. Only the auctioneer signs in to create and persist events; team owners and spectators join live rooms immediately using separate room codes or shareable links.

---

## Project Overview

Running a live sports auction with spreadsheets, group chats, or manual timers often leads to missed bids, budget calculation errors, and confusion over which team holds the winning call. **Squad X — Sports Auction** replaces all of that with a single synchronized auction floor where:

- The **Auctioneer** configures rules, players, currencies, and team limits, spins the player draw wheel, manages gavel calls, and stores dated results in private cloud history.
- **Team Owners** enter with a private **Owner Room Code**, claim or self-register their team up to the configured limit, and submit race-safe live bids with instant purse updates.
- **Spectators** enter with a separate public **Spectator Code** to watch the active player, live bid feed, countdown gauge, team purses, and final squads in strictly read-only mode.

---

## Use Cases

- **Cricket Leagues & Local Tournaments** — IPL-style franchise drafts for community, club, and turf tournaments.
- **Football, Hockey, Basketball & Volleyball Drafts** — Balanced squad building with position roles, base prices, and squad size caps.
- **Badminton & Kabaddi Auctions** — Fast-paced category bidding with customizable increments and countdown timing.
- **College & University Sports Fests** — Share a read-only spectator code on big screens or student phones while team captains bid from their own devices.
- **Corporate Championships & Fantasy Drafts** — Use world currencies or custom credit/point units with instant CSV result exports.

---

## Key Features

- **Role-Based Entry & Privacy Separation**
  - Dedicated **Private Owner Room Code** for bidding teams and a separate **Public Spectator Code** for view-only audiences.
  - Entering a spectator code on the owner join screen is rejected and redirected cleanly to the Spectator View.
  - The public spectator feed omits private owner codes, owner names, and account emails.
- **Frictionless Owner & Spectator Access**
  - Team owners and spectators require no sign-up or login to join a room.
  - Only the auctioneer authenticates (Google, Email/Password, or Anonymous) with persistent local sessions.
- **Spin-the-Wheel Player Draw (Auctioneer Only)**
  - Smooth canvas draw wheel strictly reserved for the auctioneer desk—never exposed on owner or spectator screens.
- **Synchronized 1–2–3 Countdown That Resets on Every Bid**
  - Configurable seconds-per-count step (`1 → 2 → 3`). Every new valid bid atomically resets the countdown back to zero across every connected device.
- **Atomic Bidding & Automatic Team Purse Management**
  - Validates active phase, minimum bid increment, remaining budget, squad capacity, and prevents self-outbidding inside a Firestore transaction.
- **Team Limits & Self-Registration**
  - Auctioneers can pre-add teams or let owners pick their own unique team name and badge color automatically up to the room's `maxTeams` cap.
- **Per-User Workspace Isolation & Cloud History**
  - New auctioneers start with fresh sample data and never see another user's records.
  - Returning auctioneers automatically restore their latest saved auction across devices.
  - Private **History** tab archives dated read-only results with one-click CSV export.
- **Flexible Currency Engine**
  - Built-in world currencies and custom credit/point systems with prefix/suffix formatting and compact notation.
- **Static SPA Deployment Ready**
  - Zero Express or WebSocket server required; deploys seamlessly to **Vercel** and **GitHub Pages**.

---

## System Architecture

Squad X uses a **serverless, event-driven client-to-Firestore architecture**. All real-time synchronization, atomic bidding, role isolation, and persistence run directly between the static React SPA and Firebase (Authentication + Cloud Firestore).

```text
┌────────────────────────────────────────────────────────────────────────────┐
│                        Browser Clients (Static SPA)                        │
│                                                                            │
│  ┌──────────────────────┐  ┌─────────────────────┐  ┌───────────────────┐  │
│  │  Auctioneer Console  │  │   Team Owner View   │  │  Spectator View   │  │
│  │  (Auth Required)     │  │   (No Login Needed) │  │  (No Login Needed)│  │
│  │  • Spin Wheel        │  │   • Claim/Register  │  │  • Read-Only Feed │  │
│  │  • Pause/Undo/Gavel  │  │   • Live Bidding    │  │  • Live Standings │  │
│  │  • Cloud History     │  │   • Own Squad View  │  │  • Sold Results   │  │
│  └──────────┬───────────┘  └──────────┬──────────┘  └─────────┬─────────┘  │
└─────────────┼─────────────────────────┼───────────────────────┼────────────┘
              │ Firebase Auth +         │ onSnapshot +          │ Single
              │ Firestore SDK           │ runTransaction        │ onSnapshot
              ▼                         ▼                       ▼
┌────────────────────────────────────────────────────────────────────────────┐
│                        Firebase Platform Services                          │
│                                                                            │
│  ┌─────────────────────────┐    ┌───────────────────────────────────────┐  │
│  │  Firebase Auth          │    │  Cloud Firestore (Security Rules)     │  │
│  │  • Google Sign-In       │    │                                       │  │
│  │  • Email / Password     │    │  /users/{uid}                         │  │
│  │  • Anonymous Session    │    │    /private/info (isolated PII)       │  │
│  │  • Local Persistence    │    │    /joinedTeams/{roomCode}            │  │
│  └─────────────────────────┘    │                                       │  │
│                                 │  /auctions/{auctionId}                │  │
│                                 │    /players/{playerId}                │  │
│                                 │    /teams/{teamId}                    │  │
│                                 │    /bids/{bidId} (append-only)        │  │
│                                 │                                       │  │
│                                 │  /liveRooms/{ownerCode}               │  │
│                                 │    /players/{playerId}                │  │
│                                 │    /teams/{teamId}                    │  │
│                                 │    /bids/{bidId}                      │  │
│                                 │                                       │  │
│                                 │  /spectatorFeeds/{spectatorCode}      │  │
│                                 │    (Public read-only mirror; ZERO     │  │
│                                 │     ownerCode, names, or emails)      │  │
│                                 └───────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────┘
```

### Architectural Highlights

1. **Zero-Tick Countdown Synchronization**
   - Writing countdown frames every second would waste database writes and introduce network jitter.
   - Instead, each live room stores deterministic timer anchors: `countStartedAtMs`, `countPausedProgress`, `isPaused`, and `resetPulseKey`.
   - Every connected browser runs a smooth 60fps `requestAnimationFrame` loop to render the exact gauge position locally with **zero per-tick writes**.
   - When the timer reaches `3`, the authenticated Auctioneer client atomically commits the `sold` or `unsold` outcome via a Firestore transaction.

2. **Race-Safe Atomic Bidding**
   - Every bid runs inside `runTransaction`, reading `liveRooms/{ownerCode}`, the active player, and the bidding team simultaneously.
   - If two team owners click Bid at the exact same millisecond, Firestore serializes the commits: the first wins and increments `currentBid`, while the second receives a clear rejection prompt to bid higher.

3. **Separate Owner & Spectator Data Isolation**
   - `liveRooms/{ownerCode}` disables collection listing (`allow list: if false`) so active rooms cannot be enumerated or scraped.
   - `spectatorFeeds/{spectatorCode}` is a compact, read-only public mirror updated by the authenticated auctioneer whenever room state changes (deduplicated with a payload signature to skip no-op writes). It contains **zero** `ownerCode`, emails, or private identifiers.
   - Spectators listen to a **single document** (`onSnapshot`), keeping read costs minimal even with large audiences.

4. **Per-User Cloud Persistence & Workspace Isolation**
   - Saved auctions live in `/auctions/{auctionId}` scoped strictly to `ownerId == request.auth.uid`, with scalable subcollections for `players`, `teams`, and an append-only `bids` ledger.
   - Local cache keys are namespaced per Firebase UID (`draftblock_auction_v2_<uid>`), ensuring brand-new accounts always start cleanly with sample data and returning accounts restore their latest cloud state across devices.

5. **Hardened Firestore Security Rules**
   - Strict schema validation (`hasAll`, `hasOnly`, type/range/regex checks) across every document and subcollection.
   - Immutable ownership keys (`ownerId`, `hostUid`, `ownerCode`, `spectatorCode`, `createdAt`).
   - Host-only enforcement for room creation, deletion, wheel spins, pauses, undo actions, team releases, player mutations, and spectator feed writes.
   - Scoped, state-guarded transitions for owner team registration (`teamCount <= maxTeams`) and live bidding (`phase == 'bidding'`, higher bid required).

---

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS
- **Real-Time Database & Sync:** Cloud Firestore (`onSnapshot`, `runTransaction`, `writeBatch`)
- **Authentication:** Firebase Authentication (Google, Email/Password, Anonymous)
- **Icons & Audio:** Lucide React, Web Audio API synthesized auction cues
- **Security Validation:** Firestore Security Rules + `@firebase/eslint-plugin-security-rules`
- **Deployment:** Vercel (`vercel.json`) and GitHub Pages (`.github/workflows/deploy.yml`)

---

## Project Structure

```text
├── .github/workflows/deploy.yml   # GitHub Pages CI/CD workflow
├── public/                        # Static public assets (favicon)
├── src/
│   ├── components/
│   │   ├── HeroLandingPage.tsx    # Multi-sport landing page & room code entry
│   │   ├── AuctioneerLoginPage.tsx# Firebase login (Google / Email / Anonymous)
│   │   ├── SetupView.tsx          # Roster, teams, rules & currency configuration
│   │   ├── LiveAuctionView.tsx    # Auctioneer desk, spin wheel & bidding board
│   │   ├── SpinWheel.tsx          # Canvas player draw wheel (auctioneer only)
│   │   ├── CountdownGauge.tsx     # Animated 1-2-3 bid countdown gauge
│   │   ├── TeamOwnerView.tsx      # Frictionless live bidding console for owners
│   │   ├── SpectatorView.tsx      # Read-only public broadcast view
│   │   ├── TeamsView.tsx          # Team purses & rosters overview
│   │   ├── ResultsView.tsx        # Sold/unsold summary & CSV export
│   │   ├── HistoryView.tsx        # Dated cloud auction history archive
│   │   ├── RoomShareModal.tsx     # Private owner & public spectator link sharing
│   │   └── SavedAuctionsModal.tsx # Cloud save/load dialog
│   ├── contexts/FirebaseContext.tsx
│   ├── data/                      # Currencies & sample starter roster
│   ├── services/
│   │   ├── auctionCloudService.ts # Persistent auction history CRUD & pagination
│   │   └── liveRoomService.ts     # Real-time rooms, transactions & spectator sync
│   ├── utils/audio.ts             # Synthesized auction sound effects
│   ├── firebase.ts                # Firebase initialization & error handling
│   ├── types.ts                   # Shared TypeScript interfaces
│   └── App.tsx                    # Root router, auth hydration & host orchestration
├── firebase-applet-config.json    # Firebase client configuration
├── firebase-blueprint.json        # Document schema blueprint
├── firestore.rules                # Hardened Firestore security rules
├── index.html                     # SEO & social share metadata
├── metadata.json                  # Project metadata
├── package.json
├── vercel.json                    # Vercel static SPA rewrite rules
└── vite.config.ts
```

---

## Local Development

```bash
npm install
npm run dev
```

The development server runs at `http://localhost:3000`.

### Production Build & Checks

```bash
npm run lint          # TypeScript type-checking (tsc --noEmit)
npx eslint firestore.rules   # Security rules static audit
npm run build         # Outputs static bundle to dist/
npm run preview       # Preview the production build locally
```

---

## Deployment

### Vercel
1. Connect the repository to Vercel.
2. `vercel.json` is pre-configured to run `npm run build`, serve `dist`, and rewrite SPA routes to `/index.html`.
3. Add your deployed domain under **Firebase Console → Authentication → Settings → Authorized domains** for Google Sign-In.

### GitHub Pages
1. Enable **Pages → Source: GitHub Actions** in your repository settings.
2. Pushing to `main` triggers `.github/workflows/deploy.yml`, which installs dependencies, builds `dist/`, and deploys automatically.
3. Add your GitHub Pages domain to Firebase **Authorized domains**.

---

## Developer & Product Engineer

**Yash Mishra** — Developer & Product Engineer  
Portfolio: [https://portfolio-navy-chi-383nn8ane7.vercel.app](https://portfolio-navy-chi-383nn8ane7.vercel.app)

Everything in this project—architecture, product engineering, interface design, and real-time auction workflows—is created and developed by **Yash Mishra**.
