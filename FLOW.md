# CARE AUCTION — User Flow, Game Logic & System Behavior

> **Purpose:** A local-network live auction game for an in-person CARE event.  
> **Actors:** MC, participants, mobile admin, laptop/projector.  
> **Related document:** [DESIGN.md](./DESIGN.md).

## 1. Scope and business rules

- Groups bid verbally through the MC; only the admin enters bids in the application. Participants do not need accounts or phones.
- Default four groups; dynamically configurable before the game starts, minimum two, no arbitrary maximum. Group additions/removals lock after start. Names can be corrected later without changing identity or transaction references.
- One shared starting budget for every group. Use $10,000 only as an editable demonstration default. Monetary amounts are nonnegative whole-dollar game values, not payment processing or real funds.
- The MC announces the item verbally. No item names or images are required. Automatic `Lot 01`, `Lot 02`, etc.; optional admin correction of the display label does not change the underlying lot number or identity.
- No timer. Admin starts and closes each auction manually. Highest unique positive bid wins automatically; a tie must be resolved by further bidding/correction.
- No balance deduction while bidding. Only the winning group pays its final bid, exactly once. All other balances stay unchanged.
- Purchase history includes lot identifier and final price. The projector shows remaining balances, current bids, recent purchases and total spent; a separate view displays all purchases.
- Rounds continue until admin ends the game. Final summary shows all group statistics without an overall winner or ranking.

## 2. End-to-end event flow

```mermaid
flowchart TD
    A[Start server on laptop] --> B[Open projector and mobile admin]
    B --> C[Admin signs in with PIN]
    C --> D[Configure groups and shared budget]
    D --> E[Start Game: initialize session]
    E --> F[Opening animation / READY]
    F --> G[MC announces item verbally]
    G --> H[Admin starts auction / LIVE]
    H --> I[Admin enters or corrects bids]
    I --> J{Admin closes auction?}
    J -- No --> I
    J -- Yes --> K{Unique positive highest bid?}
    K -- No: zero or tie --> I
    K -- Yes --> L[Confirm current winner and price]
    L --> M[Atomic settlement: deduct winner and record lot]
    M --> N[SOLD cinematic announcement]
    N --> O[Update projector balance and purchase history]
    O --> P{Admin next action}
    P -- Next Lot --> Q[Clear bids; increment lot; READY]
    Q --> G
    P -- Eligible Undo --> I
    P -- History --> R[Show purchase history on projector]
    R --> P
    P -- End Game --> S[FINISHED / final statistics]
```

The diagram is the ordinary happy path with correction branches. The server is authoritative; the MC is not an application actor with login privileges.

## 3. Routes, roles and presentation control

| Route | Role | Behavior |
| --- | --- | --- |
| `/` | Projector | Read-only shell follows server presentation mode: LIVE, HISTORY, SUMMARY; renders opening and SOLD transient overlays |
| `/admin` | Administrator | PIN authentication, setup, bidding, corrections, presentation control, export |
| `/history` | Read-only | Full purchase history, direct access optional |
| `/summary` | Read-only | Final summary; before FINISHED show unavailable/not complete message |

The laptop remains on `/` throughout the event. Phone controls update shared `presentationMode` and page index; the projector automatically renders the appropriate content. During active bidding, switching to history does not pause, clear or settle bids. On successful settlement, return to LIVE presentation and show SOLD when the projector is connected; End Game automatically sets SUMMARY. The admin can return to history after the overlay. Manual browser fullscreen is a local gesture; remote fullscreen cannot be guaranteed.

For large group counts and long histories, use projector pagination. Keep page state separate per presentation mode (or reset to page 1 on mode change); clamp indexes to valid pages. Optional auto-rotation is a display-only behavior, disabled by default. It must never change game phase or bid state.

## 4. Game state machine

```mermaid
stateDiagram-v2
    [*] --> SETUP
    SETUP --> READY: Start Game / initialize
    READY --> LIVE: Start Auction
    LIVE --> LIVE: Update or clear bid
    LIVE --> SOLD: Close / unique positive highest bid
    SOLD --> READY: Next Lot
    SOLD --> LIVE: Undo latest sale
    READY --> LIVE: Eligible undo of preceding sale before next auction starts
    READY --> FINISHED: End Game
    SOLD --> FINISHED: End Game
    READY --> SETUP: Confirm Reset
    LIVE --> SETUP: Confirm Reset
    SOLD --> SETUP: Confirm Reset
    FINISHED --> SETUP: New Game / Reset
```

| Phase | Allowed game operations | Public display |
| --- | --- | --- |
| SETUP | Configure groups and initial budget, Start Game | Standby / waiting for game |
| READY | Start Auction, rename groups, end, reset, eligible undo of last lot | Lot number, balances, zero bids, waiting |
| LIVE | Update/clear bids, close auction, rename, reset | Highest bid, leader/tie, live group information |
| SOLD | Next Lot, eligible undo, rename, end, reset | Winning bid, settled balance, purchases |
| FINISHED | Read history/summary, export, start new session/reset | Final summary without ranking |

Presentation controls and read operations are independent of game phase; restrict final summary to a completed game. Administrative authentication is separate from the game state. A failed validation must not change state. The optional lot label correction is a metadata action; allow it on the current lot or a selected historical lot, with audit record, without changing monetary amounts.

## 5. Setup and start

1. Admin enters PIN. Server creates an authenticated session; never send PIN or session secrets in public state.
2. Setup starts with four default group names, editable budget and Add/Remove Group controls. Validate at least two groups, nonempty trimmed names, unique stable identifiers, valid positive whole-dollar budget within safe integer bounds, and safe aggregate totals.
3. Start Game confirmation shows group count and shared starting budget. On server, atomically create/initialize the session, groups and first lot; phase READY; zero current bids; no purchases; presentation LIVE.
4. Publish a unique opening event. If already initialized, retry must not create a second session or reset balances.
5. Group count and initial budget lock. Group names may be changed until the game finishes. References use stable group IDs, not labels.

## 6. Live bidding

Admin presses Start Auction in READY. Server validates phase and starts current lot, changes to LIVE. All bids start at zero.

### 6.1 Bid update

- Admin enters an **absolute bid amount** for one group, not an additional amount. The UI can offer +$100/+$500/+$1,000 draft increments.
- Admin submits explicitly; validate server-side authenticated role, session ID, lot ID, group ID, expected phase, relevant version, whole-dollar safe integer, nonnegative amount and amount ≤ group's available balance.
- Zero means no active bid. Allow bid decreases or corrections while LIVE. Clear bid sets zero. Reject values beyond balance; do not silently clamp or deduct money.
- Commit bid, update state version, calculate highest and leaders, publish updated public state.
- Confirmation from server is required before UI reports success. Preserve focused unsaved draft text independently of polling.

### 6.2 Highest-bid selection

```ts
const highest = groups.reduce((max, g) => Math.max(max, g.currentBid), 0);
const leaders = highest > 0
  ? groups.filter(g => g.currentBid === highest)
  : [];
const canClose = phase === 'LIVE' && leaders.length === 1;
```

| Situation | Result |
| --- | --- |
| All bids zero | No leader; close unavailable |
| One positive highest bid | That group leads; close available |
| Several groups tied at highest positive bid | All tied groups indicated; close unavailable until resolved |
| Group has zero remaining balance | May submit zero only; cannot win a positive-price lot |

No timer, random tie-break, manual winner selection or automatic auction close on new bid.

## 7. Close Auction and atomic settlement

Admin confirmation shows exact current lot, winning group and price. If the state changes after preview, reject stale confirmation and ask admin to review the new result. Use expected session/lot/version and an idempotency key.

Within one SQLite write transaction:

1. Verify authenticated action, active session, current lot, LIVE phase, expected version and no active completed transaction for the lot.
2. Recalculate highest bid from persisted groups, not client input. Require a unique positive leader and sufficient remaining balance.
3. Record the final submitted bids for all groups (needed for history/undo).
4. Deduct `winningBid` from the winner only. Record balance before and after.
5. Insert completed sale with a unique sale ID and lot ID. Set phase SOLD, winning group and sale reference; increment state version.
6. Create unique SOLD event with session ID, lot ID, sale ID, winner name/ID, price, prior and resulting balance, timestamp. Set presentation mode LIVE.
7. Commit; only then return success and publish the event.

Handle retry/double-click safely: the same action key returns the existing outcome; a second conflicting settlement for the same lot is rejected. Ensure only one non-reversed completed sale can exist for a lot at a time (e.g. SQLite partial unique index). A transaction rollback leaves balances, lot state and history unchanged. Other groups' balances never change on settlement.

```text
Initial:       Group A $10,000 | Group B $10,000
Submitted:     A $1,200       | B $2,500
After close:   Group A $10,000 | Group B $7,500
B history:     Lot 01 — $2,500
Total spent:   A $0           | B $2,500
```

The SOLD overlay is not responsible for calculation. Settled state remains correct even if the projector is closed or animation is skipped.

## 8. Next Lot, corrections and reset

### Next Lot

Only from SOLD. Atomically increment the lot number, generate a new lot identity, zero all current bids, clear winner reference, set READY, preserve all balances and historical transactions. Admin manually starts the new lot. No maximum lot count except technical storage/numeric limits.

### Undo Last Auction

Allow undo of the most recent active completed sale while in SOLD, or READY immediately after advancing provided the subsequent lot has not been started. Never allow undo during a subsequent LIVE auction or after FINISHED.

Confirmation must show the sale and amount to restore. Within a transaction, validate eligibility/version, mark the original sale REVERSED (do not delete audit history), restore exactly the winning price, reopen the original lot with its saved final bid snapshot, return to LIVE, clear previous winner, restore the lot sequence if an unused next lot was created, publish a correction event and increment version. Discard/archive the unstarted placeholder lot so the next lot can be recreated without conflicting numbering. Recompute totals from valid sales only. Do not replay the original SOLD event; a new successful sale after undo receives a new sale/event ID. Use idempotency to prevent double refunds.

### Reset / New Game

Require explicit confirmation (show current group/lot context; warn if LIVE). Reset creates a new active session with retained group configuration and shared starting budget available for setup; old game data stays separated/archived rather than mixing with the new game. Active purchases, bids, winner, lot sequence and presentation state are cleared. Return to SETUP; initialize actual balances on Start Game. The old public state must not overwrite the new session via delayed responses.

## 9. Purchase history and final summary

### History

Derive group purchases and total spent from non-reversed completed sales. Keep chronology by lot number/sale sequence and stable group order. Show recent purchases on LIVE and every valid purchase on HISTORY (paginated). Display only lot identifier/optional label and price on projector; admin can also inspect balance before/after, completion time and audit status.

### End Game

Allow only READY or SOLD. If LIVE, instruct admin to resolve and close the current auction first. No countdown or automatic end condition. After confirmation, atomically set FINISHED, store timestamp, lock bids and group changes, increment version, set presentation SUMMARY and publish final event. An unstarted lot in READY is not a sold lot and is excluded from results.

Summary per group: initial balance, remaining balance, spent, number of purchased lots, highest completed purchase price and full purchase history. Overall: total groups, total completed auctions/lots sold, initial budget total, total sales/spent, total remaining balance and highest completed purchase price. No sales: highest purchase is null, display `—`. Never assign an overall winner or reorder groups into a ranking.

### Accounting invariants

```text
For every group:
  totalSpent = SUM(valid completed sale prices for this group)
  remainingBalance = initialBalance - totalSpent
  lotsAcquired = COUNT(valid completed sales for this group)
  remainingBalance >= 0
For the session:
  totalInitialBudget = SUM(initialBalance)
  totalSales = SUM(totalSpent)
  totalRemaining = SUM(remainingBalance)
  totalInitialBudget = totalSales + totalRemaining
  lotsSold = SUM(lotsAcquired)
```

Check safe numeric ranges for aggregate calculations. No floating point monetary storage. Reversed transactions are excluded from all public totals and standard CSV export.

## 10. Technical architecture

```mermaid
flowchart LR
    MC[MC and participants: verbal bids] --> A[Mobile admin /admin]
    A -->|Authenticated mutations| S[Next.js Route Handlers]
    S -->|Validated SQLite transactions| D[(Local SQLite)]
    D --> S
    A -->|Poll state| S
    P[Laptop projector /] -->|Read-only state polling| S
    S -->|Snapshot + version + events| P
    S -->|Mutation result + state| A
```

Use Next.js App Router, React, strict TypeScript, Tailwind CSS, Motion/Framer Motion, Lucide React, SQLite with Node-compatible server-side driver, Zod validation. Use Vitest for core logic and Playwright for browser tests. Run database routes in Node runtime, not edge. Keep DB in a persistent local directory outside public assets; migrations and initialization must be repeatable. No Docker, Firebase, Supabase or external services required. LocalStorage is not authoritative shared state.

### 10.1 Suggested data model

| Entity | Key fields |
| --- | --- |
| `GameSession` | id, phase, startingBalance, currentLotId, currentLotNumber, presentationMode, presentationPage, version, createdAt, finishedAt, archivedAt |
| `Group` | id, sessionId, order, name, initialBalance, remainingBalance, currentBid |
| `Lot` | id, sessionId, number, optionalLabel, status, createdAt |
| `Sale` | id, sessionId, lotId, winningGroupId, winningBid, balanceBefore, balanceAfter, bidSnapshot, status, completedAt, reversedAt |
| `GameEvent` | id/sequence, sessionId, type, payload, createdAt |
| `MutationReceipt` | sessionId, idempotencyKey, actionType, request fingerprint, result, createdAt |

Use foreign keys and scoped unique constraints (group order and lot number per session, one active completed sale per lot). Preserve sale history separately from logical lot identity so re-auction after undo is possible. Store integer amounts and nonnegative balance constraints. Use stable IDs and derive aggregated statistics from sales (or reconcile cached totals atomically). Snapshot group names in audit events if needed; public history can reference the current corrected group name. Keep admin session/auth details out of public responses.

### 10.2 Suggested API contract

All mutating routes are authenticated and validated. Names below are implementation suggestions, not existing endpoints.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/state` | Public read-only state, version, latest relevant event |
| POST | `/api/admin/login` | PIN authentication |
| POST | `/api/admin/logout` | End admin session |
| GET | `/api/admin/state` | Admin snapshot including correction eligibility |
| POST | `/api/admin/setup` | Save groups and starting budget in SETUP |
| POST | `/api/admin/game/start` | Initialize session and opening event |
| PATCH | `/api/admin/groups/:id` | Rename group |
| PATCH | `/api/admin/lots/:id` | Correct optional lot label |
| POST | `/api/admin/auction/start` | READY → LIVE |
| PUT | `/api/admin/groups/:id/bid` | Set absolute current bid (0 clears) |
| POST | `/api/admin/auction/close` | Atomically settle unique highest bid |
| POST | `/api/admin/auction/next` | Prepare next lot |
| POST | `/api/admin/auction/undo` | Reverse eligible latest sale |
| POST | `/api/admin/presentation` | Set presentation mode and page |
| POST | `/api/admin/game/end` | FINISHED and SUMMARY |
| POST | `/api/admin/game/reset` | Archive current game and return to setup |
| GET | `/api/admin/export` | CSV result download |

Mutation requests include session ID, relevant lot ID, expected version for conflict-sensitive actions and idempotency key where retries could repeat an operation. For simple bid mutations, either use expected version with conflict feedback or scoped bid revision; never apply an old lot's bid to a new one. Distinguish validation errors (`400/422`), unauthorized (`401/403`), conflicts (`409`) and unexpected server errors (`500`). Return a machine-readable code and friendly message. Never leak database details or secrets. On conflict, refresh state and require resubmission of consequential actions rather than automatically retrying stale intent.

## 11. Cross-device synchronization and event playback

- Public and admin clients poll server snapshots approximately every 500–750 ms; tune after testing. Use `Cache-Control: no-store`, dynamic routes and no cached fetch. Avoid overlapping poll requests; cancel on unmount.
- Snapshots include session ID, monotonically increasing version, phase, lot identity, groups, sale-derived totals, presentation state and latest relevant event IDs. Use a globally monotonic state revision or explicit session generation to reject out-of-order responses across resets.
- After mutation, admin consumes authoritative response immediately. Polling continues without overwriting dirty inputs. On conflict, retain draft for review.
- When first loading or reconnecting, hydrate the latest snapshot without replaying older animations. Track the newest consumed event ID for the active session. An active connected display reacts once to new opening/SOLD/closing events; repeated snapshots do not repeat them. Ignore queued stale effects when game advances or session resets. If multiple states arrive between polls, prioritize the current snapshot instead of replaying obsolete celebrations.
- The projector may show previous balance briefly during SOLD overlay, then animate to the committed server value. If interrupted, snap to latest authoritative balance. Never present a deducted balance as pending funds available for bidding.
- On network loss, show `Reconnecting…`, keep last known display clearly marked stale, and disable or safely reject admin mutations until state is refreshed. Do not queue bids automatically for later submission. Server restart restores persistent game data.

## 12. Local operation and security

Suggested package scripts:

```json
{
  "scripts": {
    "dev": "next dev -H 0.0.0.0",
    "build": "next build",
    "start": "next start -H 0.0.0.0"
  }
}
```

Install dependencies and configure `.env.local` using `.env.example` with `ADMIN_PIN`, an independent session secret and DB path. Do not commit secrets or active DB data. Hash or securely compare PIN, rate-limit failed attempts, issue server-validated HttpOnly same-site session cookies, verify request origin/CSRF protections for mutations and use HTTPS if deployed beyond a trusted local event network. Plain HTTP on the trusted LAN is a local-event compromise; do not expose this server directly to the internet. No runtime external API or font CDN required.

```bash
npm install
npm run dev
```

Laptop opens `http://localhost:3000`; phone opens `http://<laptop-lan-ip>:3000/admin`. Connect both devices to the same Wi-Fi or hotspot. On Windows, run `ipconfig` and locate the active adapter's IPv4 address; on macOS/Linux use network settings or `ip addr` where available. Allow the server port through the private-network firewall only as needed. Guest Wi-Fi/client isolation may prevent device-to-device access; use a trusted hotspot or different local network. Keep the laptop awake and plugged in. Verify both devices before event start. For a stable event build, optionally run `npm run build` and `npm start` after testing; `npm run dev` remains supported.

## 13. CSV export

Admin-only export, suggested filename `care-auction-results-YYYY-MM-DD.csv`. Include group name, initial balance, remaining balance, total spent, lots acquired, lot identifier, winning price and completion timestamp. Ensure groups with no purchases are still represented (e.g. group row with empty lot fields). Document row semantics so repeated group totals in per-lot rows are not double-counted. Escape CSV fields and neutralize spreadsheet formula injection for user-entered names/labels. Exclude reversed sales from standard results; optional separate audit export may include them.

## 14. Acceptance test matrix

| Scenario | Expected result |
| --- | --- |
| Setup with 2, 4, 8 or larger group counts | Equal starting balance; adaptive presentation; group count locks after start |
| Invalid setup / negative / fractional / unsafe values | Rejected; no state change |
| Bid above remaining balance | Rejected; previous bid preserved |
| Unique highest bid | Correct leader; close available |
| All-zero bids or tied highest bids | No winner; no charge; close blocked |
| Close with stale version | Conflict; admin must review latest winner and amount |
| Double close / concurrent close | One active sale and one deduction only |
| Next Lot | New lot identity and zero bids; balances/history retained |
| Undo immediately after sale | Exact refund, restored final bids, original sale reversed |
| Undo after advancing to unstarted READY | Prior lot reopened; sequence remains correct |
| Undo after subsequent auction started or game ended | Rejected; no balance change |
| Re-auction after undo | New sale/event ID; only valid sale counted |
| Multiple sales to same group | Remaining balance and history totals reconcile |
| Rename group / lot label | Stable transaction identity; no monetary change |
| History with many transactions | All valid purchases reachable across pages |
| End during LIVE | Rejected until resolved |
| End in READY or SOLD | FINISHED, no overall ranking, correct totals |
| Reset and late old response | New active session unaffected; old history isolated |
| Refresh / server restart | Persisted balances and transaction history restored |
| Network disconnect / reconnect | Stale display indicated, no silent bid retry, no old animation replay |
| Remote view change | Laptop shell follows admin's view without manual refresh |
| Unauthorized mutation | Rejected server-side |
| CSV with no-purchase groups / special names | All groups represented, valid safe CSV |
| Projector and mobile responsive tests | 1280×720, 1920×1080, 360×800, 390×844 usable |

Run unit tests for accounting/state machine, integration tests for SQLite transactions/concurrency/idempotency, and Playwright tests with separate browser contexts for admin and projector. Perform physical LAN/mobile/projector checks. Run `npm run build` and report actual results; do not claim tests have passed unless executed.

## 15. Implementation order

1. Shared types, currency validation, SQLite schema and migration.
2. Auth, setup, centralized state machine and transaction tests.
3. Mobile admin bidding and correction actions.
4. Projector live display and synchronized presentation mode.
5. Full history, summary, CSV and responsive pagination.
6. Cinematic animation and event deduplication.
7. End-to-end tests, local network README and actual event rehearsal.

## 16. Deliberate defaults / exclusions

No marketplace, participant login, real payment processing, product catalog, required item names, bidding countdown, overall winner ranking, arbitrary group maximum, cloud dependency or automatic tie-break. The default budget, polling interval, quick increments, optional display rotation and particular API/data model names are implementation recommendations. The prior agreed flow uses manual closing, automatic per-lot winner, optional lot-label correction, mobile admin, local persistence, remote view control, undo and final summary. This is a specification, not proof that the application or tests already exist.
