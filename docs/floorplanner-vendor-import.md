# Import vendor bookings

Open the show, then choose **Vendors → Import vendors**. The planner reads the export in the browser. You can close the preview without changing the show.

1. **Choose data.** Use the first sheet of an Excel workbook (.xlsx), a UTF-8 CSV or TSV, or paste rows with headers. Files can contain up to 5,000 data rows, 250 columns and 10 MB. The spreadsheet view also lets you type bookings directly.
2. **Match and filter.** Check the company, contact, item quantity and tier columns. Select one show and its reservation products. Leave out cases, admission, upgrades and balance payments. For a simple roster with no product or show column, use one row per vendor for one show. Turn off **Use table labels** to place everyone later.
3. **Review.** Compare the requested and premium counts with your registration records. Review personal names that might appear on the public map. Check deposits and unknown payments. Open **Contact and booking details** to correct a field. Editing a row recalculates the preview and resets conflict choices.
4. **Apply import.** Confirm the review and apply once. Undo reverses the entire import. Auto-assignment is a separate action.

## When the count is lower than expected

- The planner checks for matching orders, emails and public names within the file and against the open roster. Matches are skipped by default. Reimporting a corrected export leaves existing vendors unchanged.
- Under **Check additional orders**, compare both order numbers and quantities. Choose **Combine rows** only for separate purchases by the same vendor for the same show, product and tier. The planner adds their quantities and remembers both order fingerprints. Use **Back** to reset combinations and edits. Review orders for existing vendors and mixed tiers separately.
- For WooCommerce exports, check that **Product or item** uses **Item Name** and **Table quantity** uses **Quantity (- Refund)**. The planner holds orders with a nonzero **Order Refund Amount** for manual review, even when a quantity remains. Check which items were refunded before adding any remaining tables.
- Cancelled, failed or refunded orders can be excluded by the matched status columns. Check those matches before applying. A paid deposit counts as partial payment.
- A label must identify exactly one open table of the same tier. Correct a conflicting label, skip the row, or choose **Create vendor only** to keep the requested count with zero assignments. An invalid vendor field must be fixed or skipped.
- Auto-assignment looks for a complete group of neighboring tables at the booked tier in a single room, row and section. A shortfall or a split block leaves that booking for manual placement. Replacing an occupant, exceeding the requested count or overriding a tier requires confirmation.

## Shared computers

The show can save locally and in the connected account. A store order fingerprint helps recognize reimports. Raw order references and unrelated source columns are left out of the saved show. Keep downloaded backups, converted CSVs and private rosters confidential. **Vendors → Full roster → Public directory CSV** includes only assigned names and table labels. Review any personal names before sharing.

Use a private window when possible. When finished, verify your account save or backup, close other tabs for the same show, and choose **Project → Open saved show → Clear this workspace from this device**. This removes local saves and drawing reviews in the active workspace, including unsynced changes. Other workspaces, account copies, older unowned drafts and downloaded files remain. Sign out and close the window.

## Deployment

Deploy the planner client and its API handlers together. Cloud requests carry the opened workspace in the `x-floorplanner-workspace` header, which the server checks against the authenticated session. Reload previously open planner tabs after deployment. Existing drafts keyed only by role or show are intentionally left separate. There is no database migration.
