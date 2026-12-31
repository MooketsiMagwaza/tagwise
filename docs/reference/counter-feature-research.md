# What to improve at the stock counter

31 December 2026 · Review of `a4653cf` against the [original inventory problem](../../README.md#why-tagwise-exists)
and [launch checks](../LAUNCH.md). These priorities draw on code inspection, product
documentation and a decoder experiment. Operator interviews and a shift on a real
till remain open. See the [work orders](../WORK_ORDERS.md) for implementation status.

## Before a shop pilot

1. **Keep an uncertain movement recoverable.** The [register](../../backend/crates/register/src/repository.rs)
   recognises a repeated key on the same line, but the [movement panel](../../src/app/counter/Register.tsx)
   held the only copy. Closing it after a timeout could turn a retry into a
   second issue. Preserve the original key, line, actor and exact adjustment
   through interruptions. Never submit automatically on another operator's
   session. Test a lost response after commit, a reload and a second operator's
   intervening receipt. The first issue must appear once. Distinguish its
   original balance from the current total. [Stripe documents the retry pattern](https://docs.stripe.com/api/idempotent_requests).

2. **Make the next scan predictable.** [Zebra documents scanner output as keystrokes](https://techdocs.zebra.com/datawedge/latest/guide/output/keystroke/)
   with configurable termination. The counter returned focus to a populated
   search field. Select or clear its text after a confirmed movement or close.
   Test two different codes and then the same code twice by sending individual
   keystrokes and Enter, without clicking or replacing the field between scans.
   A scan may open a line. Changing quantity must still require confirmation.

3. **Make batches easy to distinguish.** [GS1](https://ref.gs1.org/ai/?lang=en)
   assigns separate identifiers to the trade item, lot and expiry. A product
   barcode alone may match several lots. Search across the selected site, even
   from a filtered list. Show batch, expiry, quantity and unit together. When
   codes collide, require an explicit choice. Test 26 matching lots, including
   one with no date, one with zero stock and one already expired. Sort
   available dated lots by nearest upcoming expiry, keeping other matches
   visible. [Odoo distinguishes expiry, alert and removal dates](https://www.odoo.com/documentation/19.0/applications/inventory_and_mrp/inventory/product_management/product_tracking/expiration_dates.html).
   Tagwise records expiry only. Sorting is a visual cue. It cannot determine
   whether a batch may be issued.

4. **Surface exceptions across the whole site.** Apply filters in SQL before
   returning 25 rows. Low stock means quantity at or below the line's reorder
   point. For positive quantities, show expired lines separately from lines
   expiring today through day 60, matching the sample workspace's warning
   horizon. Test yesterday, today, days 60 and 61, blank dates, a local midnight
   and a qualifying item beyond the first page. Use one calendar day for the
   query and the display. Validate with staff whether they reorder by product
   or batch before deriving purchase quantities from individual lines.

## Keep the till responsive

The [activity endpoint](../../backend/crates/register/src/controllers/register.rs)
returned 200 entries for a panel showing 25. Request only the visible rows.
Include site and batch when reconciling identical SKUs across locations.
[Shopify's inventory workflow](https://help.shopify.com/en/manual/sell-in-person/shopify-pos/inventory-management/track-and-adjust-inventory)
also ties adjustments to the selected location.

The [camera fallback](../../src/app/scan/Scanner.tsx) configured ZXing once,
then called `decode` each frame, which replaced its configured readers. In a
local Node trial with `@zxing/library` 0.21.3, I alternated a blank, a QR code
and an EAN-13 for 30 synthetic 640 × 480 grayscale frames. I set the format
hints once, left `TRY_HARDER` off and reset the reader after each attempt.

| Method | Distinct reader arrays | Correct QR | Correct EAN-13 | Blank detections |
| --- | ---: | ---: | ---: | ---: |
| `decode` | 30 | 10/10 | 10/10 | 0/10 |
| `decodeWithState` | 1 | 10/10 | 10/10 | 0/10 |

This measures reader reuse. It gives no total RAM or camera accuracy estimate.
On the slowest shop device, repeat search, adjustment and camera open/close
through a shift. Record scan failures, time to confirmation, browser process
memory and live JavaScript heap at the start, midpoint and end.
[Chrome's memory guidance](https://developer.chrome.com/docs/devtools/memory-problems)
explains how to distinguish those memory readings. Keep manual entry available
when the camera cannot read a label.
