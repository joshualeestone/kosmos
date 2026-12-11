# playsafety: the Play packet says what the live app's Data safety form should declare

docs/play-listing.md was written before launch. The app is live, and Kosmos Cloud (a computer we host for the
person), projects shared only between a person's own computers that were never sealed, and several things every
board sends (install ID, feedback report, community posts, GIF search words, the setup assistant on Kosmos's own
key, project invites, the remote-access status) make more data types declarable than the packet listed.

What changed: the checklist reads for a live app; new rows (Name, Other info, Other in-app messages, Emails,
Calendar events, Photos, Videos, Audio, Files and docs, In-app search history); Analytics added where data is
counted or used to improve the product; the top-level "shared" answer is Yes for GIF search only; four owner
attestations; the store description names Kosmos Cloud; the not-to-select list and the retention notes match the
table.

Validation: documentation only. No test, workflow or script reads docs/play-listing.md (grep over .js, .mjs, .sh
and .yml). Each claim was checked against the code at origin/main by eight blind review rounds.
