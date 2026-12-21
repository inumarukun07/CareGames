# CARE AUCTION

CARE AUCTION runs an in-person auction from one laptop. The MC announces each item and collects bids verbally. An administrator enters the bids from a phone, while the projector follows the shared game state.

## Installation

Use Node.js 22.13 or later. Node.js 24 LTS is recommended for event operation.

```bash
npm install
```

Copy `.env.example` to `.env.local`. Set `ADMIN_PIN` to an access code of 4–64 letters or digits and generate an independent secret for `SESSION_SECRET` with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep the file private. Leave `DATABASE_PATH=data/care-auction.sqlite` for the default storage location.

```bash
npm run dev
```

The server listens on port 3000 on all interfaces. Connect to a trusted local network. Limit firewall access to that network and keep the laptop awake. Use the private event network for plain HTTP. For HTTPS set `COOKIE_SECURE=true` and preserve the original host header.

For an event build run `npm run build` followed by `npm start`.

## Deploy on Vercel with SQLite (Turso)

Vercel Functions do not keep writable local files between invocations. For a durable SQLite-compatible database, connect Turso Cloud from the Vercel project **Storage** tab. The integration supplies `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` automatically.

1. In Vercel, open **Storage** and add a Turso database to this project.
2. Set `ADMIN_PIN`, a random `SESSION_SECRET`, and `COOKIE_SECURE=true` for Production. Keep `TURSO_AUTH_TOKEN` secret.
3. Redeploy, then check `/api/state` and sign in at `/admin`.

Local development without Turso credentials continues to use `DATABASE_PATH=data/care-auction.sqlite`. The existing local SQLite file is not copied to Turso automatically. Vercel requires both Turso environment variables; it will not use a local SQLite file or the old `DATABASE_URL` setting.
## Connect the projector and phone

1. On the laptop open `http://localhost:3000/`. Click the fullscreen control locally if you need it. Leave the projector on this URL throughout the auction.
2. On Windows run `ipconfig` and identify the IPv4 address for the laptop’s active Wi-Fi or Ethernet adapter. On macOS or Linux use the network settings or `ip addr`.
3. Connect the phone to the same Wi-Fi or hotspot, open `http://<laptop-ip>:3000/admin`, and sign in with the PIN. If devices cannot reach each other on guest Wi-Fi, use a network that permits local device traffic.
4. In the admin’s **Display** tab use **Live**, **History**, or **Summary** and the page controls. The laptop follows automatically. Direct read-only links are available at `/history` and `/summary`.

Click **Sound effects** in the projector’s top-right corner to enable or mute audio. Sound starts muted each time the projector page loads.

## Run an auction

1. Enter one starting balance in USD and edit the group list. A fresh installation starts with four groups and $10,000,000 each. Start with at least two groups and enough per group to meet Lot 01's $2,500,000 opening bid. **Save setup** persists the configuration before the game starts.
2. Press **Start game** and confirm. The projector plays the opening when already connected.
3. Each catalog lot shows its product name and opening bid. When the MC announces it, press **Start auction**. Enter a whole-dollar bid at or above the opening bid and tap **Update**. **Clear bid** sets it to zero. For Lot 19, enter the opening bid agreed by the host and tap **Save opening bid** before starting.
4. Press **Close auction** and review the lot, winner, and amount. Closing requires a unique positive highest bid. SQLite settles the purchase before the projector plays SOLD, and only the winner pays.
5. Press **Next lot** to prepare the next numbered lot. In **Records**, **Undo last auction** can reverse the most recent sale until the next lot starts. It restores the winner’s balance and all final bids for the reopened lot.
6. In **Settings**, rename groups or correct a lot label. Use **Display → History** to show what each group bought and paid, or **Display → Summary** to see the running ranking by the total market value of completed purchases. When no lot is open, choose **End game** to show the final winner. **Reset game** or **New game** archives the session and carries the group names and budget into a new setup.
7. In **Records**, use **Export CSV** to download results. The CSV has one row per completed purchase and a blank purchase row for each group with no purchases. Group totals repeat on per-purchase rows. Count them once per group. Reversals appear in the admin transaction log and are excluded from the result export.

If the connection drops, keep the draft and wait for the live state to return before submitting. When a request times out, check the saved bid, phase or transaction record before trying again. The app does not queue writes.

## Data and verification

SQLite creates its tables on first use. Back up the database when the server is stopped, or use the SQLite backup API while it is running. Keep the database and its WAL files outside the public directory. The development and production commands use the same configured path.

```bash
npm run lint
npm run typecheck
npm run test
npx playwright install chromium
npm run test:e2e
npm run build
```

Playwright starts its own development server on port 3100, uses an isolated database, and saves captures to `screenshots/`.

The product references are [DESIGN.md](DESIGN.md) and [FLOW.md](FLOW.md). The [audit](AUDIT.md) records verification and limitations. Locally bundled Cormorant Garamond and Manrope are distributed under the SIL Open Font License in [licenses](licenses/).

