# kosmos#8046 slice A1: answering a question in the native chat

Taken 2026-12-07 at 2173cc6cbc on a read-only boot of the `moto-g-play-2024-api35` AVD (Android 15; port 5590, never
kosmos718), through tools/queued-heavy.sh, from the debug-only `ChatFixtureActivity` (fixed rows, no sign-in, no Mac):
`--es show question --es choice <state>`, read against a fixed clock. The question has two plain options and one
lasting one (3). No crash in the log across the run (`FATAL EXCEPTION` count 0).

| Shot | What it shows |
|---|---|
| light-ready | the live question with its buttons, ready to press |
| light-armed | the lasting choice after its first press: a 2 dp edge and "Press it again to choose it." |
| light-pressing | a press in the air: buttons off (half alpha), "Sending…" |
| light-answered | just answered: buttons off for the 6 s lock, "Sent." |
| light-unsure | a press that may have gone: buttons off, the not-sure line in the danger colour under the buttons and above the box |
| light-typing | a typed message in the air: buttons off, no line (the iPhone's same state) |
| dark-ready, dark-armed, dark-unsure | the same in dark mode |
| large-ready, large-armed | font scale 1.5: one button per line, full width |

Not shown: a press against a live Mac. No Mac on the test account can raise a question, so no press has reached a real
agent (the PR says so). The rules behind each state are unit-tested in `ChatChoicesTest`.
