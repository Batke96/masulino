# Business decisions required before a live venue

Production confirmation refuses a fixture rule. `assertCanUsePublishedRule` requires `businessDecisionsConfirmed`, a cancellation policy, and `fixture = false` when `NODE_ENV=production`.

Do not invent these values in the client. Publish a matching `venue_rules` row (see `pnpm db:publish-venue-rule` / seed) after this table is confirmed.

| Decision | Status | Confirmed value |
| --- | --- | --- |
| Legal name and location of the venue | Confirmed | Masulino, Standort laut aktiver `locations`-Zeile (Pilot: ein aktiver Standort) |
| IANA timezone | Confirmed | `Europe/Berlin` |
| Opening hours (public website) | Confirmed | `packages/contracts/src/schedule.ts`: Mo–Fr 14–19, Ferien Mo–Fr 12–19, WE/Feiertag 10–19; Heiligabend 12–17; Neujahr 12–19. Birthday/Kita slots same file. |
| Staff rule envelope (`venue_rules.opening_hours`) | Confirmed | Mo–Fr 09:00–19:00 (540–1140), Sa/So 10:00–19:00 (600–1140) |
| Party sizes, table combinations, and adult seating | Confirmed | Adult seating `required`. Combinations and Comfort/Deluxe packages required at the location. |
| Occupancy buffers | Confirmed | `buffer_before_minutes = 0`, `buffer_after_minutes = 0` |
| Slot / horizon | Confirmed | `slot_minutes = 30`, `horizon_days = 90` |
| Package names, durations, and prices in euro cents | Confirmed | Website preview only (`summeVorschau`). Formula in `website-pricing.ts` is a reference; the posted preview may differ. No card capture on the website. |
| Deposits | Confirmed | Not collected. No card data exists |
| Cancellation wording and deadline | Confirmed | Stornierungen und Terminänderungen bitte telefonisch oder per E-Mail an info@masulino.de. Bis 7 Tage vor dem Termin ist eine kostenfreie Stornierung möglich. Bei späterer Absage oder Nichterscheinen behalten wir uns vor, die vereinbarte Leistung ganz oder teilweise in Rechnung zu stellen. Umbuchungen auf einen anderen Termin sind nach Verfügbarkeit möglich und gelten als neue Vereinbarung. |
| Guest edits | Confirmed | Phone and notes only. Date, party size, package, email, and cancellation stay with staff |
| Marketing consent | Confirmed | Separate from a booking. Withdrawal wins |
| Campaign pause and inactivity window | Not approved | The 14-day and 60-day figures are copy |
| Weather or discount campaigns | Not approved | No forecast is connected |
| Loyalty earn and redeem rates | Not for this MVP | No euro value and no retention period |
| Working-time and break rules | Not for this MVP | Fixture warnings are not a statement of German working-time law |
| Payments and Ready2Order | Confirmed for MVP | Not connected. Booked value, payments, sales, and refunds stay separate. Till is source of received money. |
| `businessDecisionsConfirmed` | Confirmed | `true` — production may accept website requests into confirmed reservations |

`businessDecisionsConfirmed` may be set only after this table is filled by someone who can speak for the venue.
