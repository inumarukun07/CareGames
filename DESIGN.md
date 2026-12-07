# CARE AUCTION — Design System & UI Specification

The supplied Auction Ready image defines the visual direction for the projector. [FLOW.md](FLOW.md) defines auction behavior, state, permissions and accounting.

## Visual identity

| Role | Color |
| --- | --- |
| Main canvas | `#080808` |
| Secondary background | `#0D0C0A` |
| Ivory text | `#F1E9D5` |
| Champagne gold | `#D8BC80` |
| Accent gold | `#C9A45C` |
| Secondary text | `#AAA69C` |
| Hairline divider | `#353128` |

Use a subtle warm radial wash behind the wordmark and status. Concentrate the brightest gold along the edges of the bid strip. Use local Cormorant Garamond in medium weight for presentation headings, group names and amounts. Use local Manrope for labels, supporting text and admin controls. Set monetary values in tabular lining numerals and format them as whole dollars.

At 1920 × 1080, target 48–56 px for the wordmark, 88–104 px for the main heading, 22–26 px for supporting description, 18–22 px for the bid-strip label, 64–80 px for its amount, 36–44 px for group names, 52–64 px for balances, and 38–46 px for group bids. Scale typography with the viewport and keep monetary values readable in each group.

## Projector

| Section | Approximate share of a 16:9 canvas | Treatment |
| --- | --- | --- |
| Branding | 12% | Center small tracked CARE over serif AUCTION. Add one hairline beneath the header, inset 4–5% from each edge. Keep fullscreen available through a discreet button that hides in fullscreen. |
| Status | 28% | Center Auction Ready with “Bidding will begin when the host is ready.” During bidding show the lot identifier over “Live Bidding.” After the winner reveal show “Sold” and the winning group. Maintain a stable status area. |
| Highest bid | 10% | Use a full-width strip with softly lit edges. Center the uppercase label and large champagne serif amount with one vertical hairline between them. Use “Tied bid” when the lead is shared and “Winning bid” after settlement. |
| Groups | 42% | Center group names, remaining balances, current bids and purchase totals in open columns. Use only thin vertical dividers between adjacent groups. |
| Breathing room | 8% | Keep the lower edge quiet. Show pagination when needed, and a compact sales total after purchases occur. |

### Group overview

Maintain creation order. Use two, three or four equal desktop columns according to the number of groups on the page. Sessions with more groups use admin-controlled pagination of up to four groups per page. On compact widths use one or two columns and allow vertical scroll.

Use the name once. Display remaining balance as the largest group-level figure. Current bid is secondary and champagne gold. After settlement label it Final bid. Use one purchase summary line, for example “0 lots · Spent $0.” After settlement, show recent lot identifiers and prices in plain rows, with up to two rows on smaller projector displays and three on taller ones. Full history remains in the History view.

Use champagne lettering and a light warm wash for a leading group, along with a small “Leading” label. Show tied groups equally and name the tie above the columns. Mark the settled group “Winner.” These states preserve column widths and positions.

### History and final summary

Retain direct and remote access. Use large serif headings, generous spacing, hairlines and open rows for transactions and statistics. History exposes every valid purchase with pagination. Summary shows group and auction totals in creation order. The per-lot winner reveal remains the only celebratory ranking cue.

### Mobile admin

Keep the practical control layout with visible input labels, generous touch targets, currency prefixes, validation feedback, and the sticky auction action. Share the projector palette while retaining the mobile layout, authentication and remote presentation controls described in FLOW.md.

## Motion

Use a short fade for presentation changes and a gentle lift for the wordmark. Stagger group entry after the opening, interpolate the bid and balance, briefly emphasize a changed bid, and fade new purchase rows in. Reserve the full-screen SOLD ceremony for the winner reveal, with the lot, group and winning value over restrained warm lighting. Avoid particle effects. Respect reduced-motion settings with short fades and immediate figure updates.

## Acceptance criteria

- Auction Ready follows the reference closely at 1280 × 720, 1366 × 768, 1920 × 1080 and 2560 × 1440. Four typical groups fit those projector sizes without scrolling.
- Group balances remain clear with purchases, large amounts, long names, ties and multiple group pages.
- The 390 × 844 mobile admin retains bidding, records, corrections and remote presentation controls.
- Settlement, refresh, reconnection and view switching preserve current data and never replay an already settled sale.
- Check the actual screen and viewing distance at the event venue before projection.

