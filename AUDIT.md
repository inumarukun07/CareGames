# CARE AUCTION implementation audit

## Reference-led projector redesign

The 1920 × 1080 Auction Ready render was compared with the supplied reference and the previous projector screen. The rendered header, status and bid strip occupy 11.8%, 27.9% and 10.4% of the screen height. The group grid begins at 56.6%. The newest screen uses open centered columns, a single full-width gold strip, and one group totals line. The status, bid strip and columns remain in place across Ready, Live and Sold.

The design now uses the requested ivory and champagne palette, medium Cormorant Garamond and a narrow spotlight behind the header. Thin dividers replace boxes on the live screen and summary group list. The fullscreen control hides in fullscreen, and the display still reports connection loss. Settled groups show compact recent purchases. Shorter projector screens show two recent entries, taller screens three, and the History view retains all entries.

The desktop capture checks assert no horizontal overflow and no body scroll at 1280 × 720, 1366 × 768, 1920 × 1080 and 2560 × 1440 for the four-group Ready and Live screens. The projector and mobile admin were exercised in independent Chromium browser contexts, including fullscreen, lead and tie states, SOLD, balances, history, summary, dynamic groups, reconnection and remote pagination. Mobile admin was captured at 390 × 844 and 360 × 800.

| Capture | Comparison or evidence |
| --- | --- |
| Auction Ready | [Before](screenshots/before-redesign/auction-ready-1920x1080.png) · [After](screenshots/redesign/auction-ready-1920x1080.png) |
| Live bidding | [Before](screenshots/before-redesign/live-1920x1080.png) · [After](screenshots/redesign/live-1920x1080.png) |
| Bid outcomes | [Leading](screenshots/redesign/leading-1920x1080.png) · [Tied](screenshots/redesign/tied-1920x1080.png) · [SOLD](screenshots/redesign/sold-1920x1080.png) · [Settled](screenshots/redesign/settled-1920x1080.png) |
| History | [Before](screenshots/before-redesign/history-1280x720.png) · [After](screenshots/redesign/history-1280x720.png) |
| Summary | [Before](screenshots/before-redesign/summary-1920x1080.png) · [After](screenshots/redesign/summary-1920x1080.png) |
| Groups and mobile | [2 groups](screenshots/redesign/groups-2-1920x1080.png) · [3 groups](screenshots/redesign/groups-3-1920x1080.png) · [6 groups](screenshots/redesign/groups-6-1920x1080.png) · [19 groups](screenshots/redesign/groups-19-1920x1080.png) · [Mobile admin](screenshots/redesign/admin-bidding-390x844.png) |

The visual audit caught screenshots taken before bid numbers and group entrances had finished. The capture now waits for both tied bids to settle and for the expected group page and entrance to render. The browser suite uses a separate SQLite database and Next.js build directory, which allows it to run alongside the open preview. [DESIGN.md](DESIGN.md) describes the redesign. The SHA-256 of [FLOW.md](FLOW.md) remained `7EC49CE90A58AEBA9E7CB4DCD127FA5D1C5B414E6480E4D9B055FB1628D69343`. No tests wrote to the active game records.

Redesign verification passed with `npm run dev`, `npm run lint`, `npm run typecheck`, `npm run test` (14 cases), `npm run test:e2e` (one two-context scenario, 26 screenshots), and `npm run build`. The visual comparison used rendered Chromium screenshots and browser measurements. Physical projector readability was outside this browser review.

## Original application verification

Verified on 7 December 2026 with Windows, Node.js 25.2.1, Next.js 16.5.0 and Playwright Chromium. At initial delivery, SHA-256 checks confirmed both specification files matched the originals supplied in `C:/Temps`.

## Requirements and evidence

| Area | Result |
| --- | --- |
| Setup | Four groups and $10,000 per group by default. Shared positive whole-dollar budget, aggregate overflow validation, stable IDs and configurable group count. Tested 2, 4, 8 and 38 groups in SQLite. |
| Live bidding | Absolute bids, independent drafts, suggestions that only edit the draft, clear bid, server balance checks, rejection of invalid numbers, and tie and zero-bid handling. No bidding timer. |
| Settlement | Confirmation captures session, lot and version. SQLite verifies the highest unique bid, charges only its group and records the transaction and SOLD event in one commit. Concurrent API requests produced one success and one conflict. Repeating the same request returned the original applied revision. |
| Next lot and undo | Lot IDs and sequential numbers, zero bids on the next lot, spent and balance reconciliation, exact refunds in SOLD and in unstarted READY, retained reversal history, and a fresh sale ID and event on re-auction. |
| Corrections and archives | Tested change of group name and lot label with stable references and unchanged amounts. FINISHED locks bids and group names. Reset archives the old session and retains the configuration for setup. Old writes conflict. |
| Synchronization | 600 ms sequential polling with no-store responses, globally increasing revisions and direct mutation responses. Two independent browser contexts verified remote presentation, offline feedback, draft preservation, reconnection, and no replay on loading or reconnecting after a sale. |
| History and summary | Every valid purchase is reachable via page controls. Totals include group budgets, remaining funds, spending, number of purchases and highest price. Groups stay in creation order. Summary unlocks at FINISHED. |
| Authentication and CSV | PIN, rate-limited login, server-validated HttpOnly SameSite cookie, origin verification and admin-only audit/export. Verified invalid PIN, unauthenticated mutation, foreign origin, HTTP 429, logout, downloadable CSV, quoting, spreadsheet-safe names, and rows for groups without purchases. |
| Persistence | Restarted an isolated production server with a sold lot. Session, sale, balance, revision and login survived. Undo after restart restored the exact balance. |
| Local operation | Production setup and login worked over the host Wi-Fi IPv4 address using Chromium mobile emulation. Development and production bind to all interfaces. App data is initialized under `data/` outside the public directory. |

## Design checklist

- [x] Black and champagne-gold palette, typographic CARE AUCTION lockup, flat group sections, and thin separators. The palette uses the reference tokens. No product art or product fields.
- [x] Current highest bid leads the presentation and each group’s balance leads its section. Labels identify ties, leaders, and the sold lot without relying on color.
- [x] Cormorant Garamond and Manrope are bundled locally with their licenses. Cormorant Garamond’s font tables expose both tabular and lining numerals. The app consistently formats whole US-style dollars, including zero.
- [x] Opening title and divider reveal, staggered group entry, bid interpolation and pulse, leader transition, SOLD reveal, settlement count-down, view transitions and closing reveal. The browser test observed opening, SOLD and closing on a projector with an established connection.
- [x] Keyboard entry and focus ring, named status and action controls, 48 px setup targets, and reduced-motion CSS verified in a production browser session.
- [x] Computed contrast samples were 16.05:1 for main text on admin surfaces, 7.64:1 for muted text on active surfaces, 6.97:1 for gold labels on warm black, 8.25:1 for text on primary buttons, and 3.50:1 for input boundaries.

## Responsive and screenshot review

All seven requested viewports were exercised in Chromium. Playwright asserted no horizontal overflow in every capture and no body scroll on the four-group desktop live screen. The desktop and mobile screenshots were opened and inspected.

| Screen | Evidence |
| --- | --- |
| Setup and bidding | [Setup 360×800](screenshots/setup-360x800.png), [setup 390×844](screenshots/setup-390x844.png), [bidding 360×800](screenshots/admin-bidding-360x800.png), [bidding 390×844](screenshots/admin-bidding-390x844.png) |
| Mobile and tablet live | [360×800](screenshots/live-360x800.png), [390×844](screenshots/live-390x844.png), [768×1024](screenshots/live-768x1024.png) |
| Projector live | [1280×720](screenshots/live-1280x720.png), [1366×768](screenshots/live-1366x768.png), [1920×1080](screenshots/live-1920x1080.png), [2560×1440](screenshots/live-2560x1440.png) |
| Leading, SOLD and settlement | [Leading bidder](screenshots/leading-1920x1080.png), [SOLD reveal](screenshots/sold-1920x1080.png), [settled balance and purchase](screenshots/settled-1920x1080.png) |
| Records | [Purchase history](screenshots/history-1280x720.png), [final summary](screenshots/summary-1920x1080.png) |
| Dynamic layouts and large amounts | [2 groups](screenshots/groups-2-1920x1080.png), [3 groups](screenshots/groups-3-1920x1080.png), [6 groups](screenshots/groups-6-1920x1080.png), [8 groups](screenshots/groups-8-1920x1080.png), [19 groups](screenshots/groups-19-1920x1080.png) |

## Executed verification

| Command or check | Result |
| --- | --- |
| `npm install` | Completed. npm reported zero known vulnerabilities at install time. |
| `npm run dev` | Started and served the Playwright scenarios. |
| `npm run lint` | Passed with zero ESLint errors and warnings. |
| `npm run typecheck` | Passed. |
| `npm run test` | 14 Vitest cases passed. |
| `npm run test:e2e` | Two-context auction scenario passed and produced 21 screenshots. |
| `npm run build` | Passed. All four pages and live API handlers built successfully. |
| `npm start` | Production listen, Wi-Fi-address access and isolated process restart passed. |

## Fixes and implementation choices

- Next development initially blocked HMR for the loopback address, delaying client hydration. Explicit development origins now include loopback and the machine’s active IPv4 interfaces. An explicit Turbopack root also removes ambiguity from the parent directory’s lockfile.
- Browser captures wait for the confirmed connection, auction phase and settled bid animation before taking the relevant screenshots.
- Admin mutations use typed actions through one authenticated Route Handler. The suggested separate URLs in FLOW.md are represented by actions sharing the same version, idempotency and validation checks.
- Live display uses groups of up to four per projector page. History and summary use one group and up to six lot rows per page, with repeated group totals. Pagination is manual. Mode controls reset to page one when changing views, and settlement brings the winner’s page into view.
- Browser fullscreen requires a local gesture. Room lighting, viewing distance, physical phone-to-laptop Wi-Fi, and the phone’s native on-screen numeric keyboard still need an on-site rehearsal. Chromium emulation tested layout and the laptop’s LAN address.
- The installed Node.js runtime labels its built-in SQLite module experimental. The application uses Node.js 22.13 or later and does not require a separate database service.

