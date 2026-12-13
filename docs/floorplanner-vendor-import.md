# Import vendor bookings

Open the show, then choose **Vendors → Import vendors**. The planner reads the export in the browser. You can close the preview without changing the show.

1. **Choose data.** Use the first sheet of an Excel workbook (.xlsx), a UTF-8 CSV or TSV, or paste rows with headers. Files can contain up to 5,000 data rows, 250 columns and 10 MB. The spreadsheet view also lets you type bookings directly.
2. **Match and filter.** Check the company, contact, item quantity and tier columns. Select one show and its reservation products. Leave out cases, admission, upgrades and balance payments. For a simple roster with no product or show column, use one row per vendor for one show. Turn off **Use table labels** to place everyone later.
3. **Review.** Compare the requested and premium counts with your registration records. Review personal names that might appear on the public map. Check deposits and unknown payments. Open **Contact and booking details** to correct a field. Editing a row recalculates the preview and resets conflict choices.
4. **Apply import.** Confirm the review and apply once. Undo reverses the entire import. Auto-assignment is a separate action.

## When the count is lower than expected

- The planner checks for matching orders, emails and public names within the file and against the open roster. Matches are skipped by default. To change an existing booking, check the proposed difference under **Changes to existing bookings** and select it explicitly. An omitted order never cancels an existing booking. A change that would remove assigned seats or change locked tiers requires manual review.
- Under **Check additional orders**, compare both order numbers and quantities. Choose **Combine rows** only for separate purchases by the same vendor for the same show, product and tier. The planner adds their quantities and remembers both order fingerprints. Use **Back** to reset combinations and edits. For one eligible standard row and one premium row, choose **Review split bookings**. Confirm both purchases. Save a show backup to retain both counts.
- For WooCommerce exports, check that **Product or item** uses **Item Name** and **Table quantity** uses **Quantity (- Refund)**. A nonzero **Order Refund Amount** requires review. An existing order can offer a quantity reduction only when an explicit net quantity is available. Check which items were refunded before adding any remaining tables.
- Cancelled, failed or refunded orders can be excluded by the matched status columns. Check those matches before applying. A paid deposit counts as partial payment.
- A label must identify exactly one open table of the same tier. Correct a conflicting label, skip the row, or choose **Create vendor only** to keep the requested count with zero assignments. An invalid vendor field must be fixed or skipped.
- Auto-assignment looks for a complete group of neighboring tables at the booked tier in a single room, row and section. A shortfall or a split block leaves that booking for manual placement. Replacing an occupant, exceeding the requested count or overriding a tier requires confirmation.

## Shared computers

The show can save locally and in the connected account. A store order fingerprint helps recognize reimports. Raw order references and unrelated source columns are left out of the saved show. Keep downloaded backups, converted CSVs and private rosters confidential. **Vendors → Full roster → Public directory CSV** includes only assigned names and table labels. Review any personal names before sharing.

On a shared computer, start in **Show desk → Files & offline → Open temporary workspace** before opening a private show. Device drafts, templates and recovery points in this mode disappear on reload or close. Downloaded files remain. Use a private window when possible. When finished, verify your account save or backup, close other tabs for the same show, and choose **Project → Open saved show → Clear this workspace from this device**. This removes local saves and drawing reviews in the active workspace, including unsynced changes. Other workspaces, account copies, older unowned drafts and downloaded files remain. Sign out and close the window.

## Running the show

Open **Vendors → Show desk** to inspect demand by tier and filter unassigned, partial, extra or mismatched bookings. Auto-assignment processes dated registrations first, oldest first. Ties and bookings without dates keep roster order. Check registration dates before placing vendors, especially when combining exports with different time zones. Each tier needs its own continuous group. If either group is unavailable, the planner leaves the whole booking for review.

- Select open tables on the map and set a sponsor, staff, internal or guest hold. Release the hold to make them available again.
- Use **Edit booking** to enter separate standard and premium quantities. Lock assignments to keep a vendor’s seats and requested tiers fixed. Unlock before moving or releasing seats.
- On **Check-in**, record arrivals and no-shows, deposit or prepaid amounts, cumulative cash, and case pickup and return counts. Recording amounts does not move money. A missing total means the amount due is unknown.
- On **Files & offline**, save a recovery point or venue template. A template omits vendors, assignments, dates and background images. The workspace retains the last ten recovery points, including automatic copies before bulk changes. Restoring opens a separate local copy.

### Offline shift

1. Download the encrypted check-in kit before leaving and keep its passphrase separate. Open the HTML file in Chrome or Edge and unlock it. Test the file before relying on it.
2. Keep the file open. Changes stay in that page until you download a log. Download a new encrypted log after changes. The kit cannot reopen a log once closed.
3. Back in the original show, enter the same passphrase and import only the latest log. Check the review and apply it once. A stale booking rejects the batch. Review conflicts manually and retain the log until the account save is verified.

### Public map and staff

Use **Project → Open saved show → Copy current show to account** for a standalone layout. Under **Show desk → Share & team**, review the displayed event name, vendor names and table labels. Publishing is optional. The map shows a snapshot of the saved revision. Publish again to reflect changes. Each assignment link highlights a vendor in the full public directory. Anyone with a link can see all published names. Taking the map down invalidates its links and QR code. A new publication after removal gets a new address.

Owners can grant one layout at a time to verified accounts with planner access. Editors can see private data, save changes and export copies. Only the owner manages access and publication. Save and reopen the latest account copy when handing off a shift. If someone saves a newer revision, keep a backup of your edits, reopen that revision and reapply the changes. The planner does not merge simultaneous edits. Revocation cannot recall existing downloads or previously saved local copies.

### Kansas Card Show connection

In the standalone admin planner, **Import vendors → Kansas Card Show registrations** retrieves selected table products on demand. The connection requires server-only settings `KCS_WC_PLANNER_USER_ID` for the authorized admin, plus `KCS_WC_CONSUMER_KEY` and `KCS_WC_CONSUMER_SECRET` for a read-only WooCommerce integration. Leave these unset to keep the connection disabled. Keep credentials out of client code, exports and chat.

Use product IDs for one show. The server reads from `https://kansascardshow.com/wp-json/wc/v3/orders`, narrows the result to selected products, and sends booking fields to the same import preview. Check variations, deposit products, cancelled orders and refunds before applying. Missing or inconsistent pagination stops the pull. Use a filtered export for large orders or if the connection is unavailable.

## Deployment

Deploy the planner client and its API handlers together. Cloud requests carry the opened workspace in the `x-floorplanner-workspace` header, which the server checks against the authenticated session. Reload previously open planner tabs after deployment. Existing drafts keyed only by role or show are intentionally left separate. The existing cloud table initializer adds the collaborators, public key, published map and revision columns plus a unique key index. The deployment database role needs permission to apply those changes. Test grant, revoke, stale saves, publication and takedown with two isolated staging accounts before using live vendor data.
