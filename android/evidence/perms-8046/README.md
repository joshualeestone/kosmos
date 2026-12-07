# kosmos#8046 slice A2: answering a permission in the native chat

Taken 2026-12-07 at 247b9943da on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never
kosmos718), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no sign-in, no Mac),
read against a fixed clock. The card's prompt has Yes (Allow, 1), a lasting "Yes, and don't ask again this session"
(2, under Show details) and No (Deny, 3). Show details was opened by a tap. No crash in the log across the run.

| Shot | Fixture | What it shows |
|---|---|---|
| p-light-ready | `--es show permission` | "Wants to change a file: newsletter-dec.docx.", "It says: Edit file", Allow and Deny at equal weight, Show details closed |
| p-light-details | the same, Show details tapped | the reason, the detail box (14 lines, then it scrolls), and the other option; the whole card scrolled into view |
| p-light-delete | `--es kind delete` | a delete: the what-words in the danger colour |
| p-light-armed | `--es choice armed` (option 2) | the lasting option armed: Show details opened by itself, the arm note under it |
| p-light-allowed | `--es choice answered` (option 1) | "Allowed.": Allow and Deny gone once it went |
| p-light-unsure | `--es choice unsure` | the not-sure line under Allow and Deny and above the box |
| d-light-ready | `--es show denyonly` | the deny-only card: the two fixed sentences and Deny only |
| d-light-denied | `--es show denyonly --es choice answered` | "Denied.": Deny gone |
| a-light-asking | `--es show asking` | a permission with no buttons while the agent waits on it: "Dana needs your permission. Answer it on your computer." |
| p-dark-ready, p-dark-delete, d-dark-ready | | the same in dark mode |
| p-large-details, d-large-ready | font scale 1.5 | large text |

Not shown: a press against a live Mac. No Mac on the test account can raise a permission prompt, so no press has
reached a real agent. The rules behind each state are unit-tested in `ChatPermissionsTest`.
