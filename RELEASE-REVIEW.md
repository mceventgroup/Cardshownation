# Website release review

Record the candidate revision, reviewer, date, tested paths, browser and results in the release notes or pull request. Mark irrelevant items N/A with a reason. Resolve regressions before publishing. If a change affects a promise to visitors, compare the policy with the actual behavior before rollout.

## Automated checks and human review

1. Open Privacy from the public site. Compare disclosures with collection, processors, retention and deletion practices.
2. Check Terms and any account agreement. Recheck operator, marketplace rules and changed features.
3. Compare the cookie notice with the actual essential and optional tools.
4. In a fresh browser, reject optional cookies, reload, reopen choices and withdraw consent after testing opt-in.
5. Check pricing, cancellation and refund terms at purchase. For marketplace links confirm the seller and listing control returns. For free services check that charging requires a separate decision.
6. Verify consent wording and defaults on changed forms. Keep marketing optional and distinct from required account terms.
7. Confirm each requested field is needed. Use fictitious data. Check deletion and avoid personal details in URLs and logs.
8. Check network requests before consent, on rejection, on individual opt-ins and after withdrawal. Check GPC and sensitive pages. Keep form values out of events.
9. Review new scripts, iframes, external processors and data sent to them.
10. Check main landmarks, heading order, screen-reader names, zoom to 200% and 320 CSS pixel reflow.
11. Verify meaningful image descriptions and empty alt only for decorative or redundant images.
12. Check WCAG AA contrast including focus and errors. Aim for 4.5 to 1 normal text and 3 to 1 large text.
13. Tab and Shift+Tab through navigation, forms and dialogs. Check focus, Escape, keyboard submission and error recovery.
14. Check action names including icon buttons and repeated links in context.
15. Verify review provenance and disclose incentives or relationships.
16. Retain evidence for experience, feature, price and accuracy claims.
17. Check legal operator and support details against business records.
18. Record rights and permissions for new photos, artwork, data and software.
19. Recheck business registration and brand rights when operator, name or markets change.
20. Review service-specific risks including minors, ownership of goods, AI uploads, marketplace access, payment changes and private account data.

## After publishing

Smoke-test the intended hostname and changed paths, legal links, refusal and preference recovery. Compare behavior to the candidate. Keep the prior working revision for rollback. Never attach customer details, secrets or raw tracking logs to the evidence.
