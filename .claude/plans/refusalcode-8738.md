# refusalcode-8738: the final-or-retry decision reads a structured refusal code (kosmos#8738)

One item from #8738's sender list: "The final-versus-retry decision reads the refusal code out of the uploader's
sentence (`refusalOf`); a structured code on the result would not drift with wording."

## What was there

- `remote.macRequest` already returns the tunnel's structured refusal, `refusal: { status, code, currentEpoch }`, when
  the tunnel prints one (kosmos#5744). `backupupload.askSigned` ignored it and parsed status and code out of `because`.
- A failed snapshot (`backupsnapshot.takeSnapshot`) returned no code or status for a chunk or manifest grant refusal,
  so `handoversend` and `backupsnapshot.lostAnswer` parsed them out of the sentence again.

## Built

- `refusalOfAnswer` (backupupload, exported): a failed macRequest answer's status and code, each field from the
  structured refusal when it has one, else from the sentence (an older tunnel prints no structured refusal, and the
  tunnel leaves out a code that fails its own rule). `askSigned` uses it, and its result carries `status` beside
  `code`.
- `takeSnapshot`: the chunk-grant, over-allowance and manifest-grant failures carry `code` and `status`
  (`refusalFields`). The result's doc comment lists them.
- `lostAnswer` reads `m.status`, and the sentence only for a result without one (an uploader given in deps); `handoversend` reads `r.code` for the snapshot result and the kept-manifest resend.
  The `/done` answer (a bare `macRequest` result) uses `refusalOfAnswer` too, so both places follow one rule.
- Test fakes in `handoversend-8710.test.js` that stand for a failed snapshot or upload now carry `code` and `status`,
  as the real results do.

## Tests

- `handoversend-8710.test.js`: a code on the result with a neutral sentence is final; a sentence naming a final code
  with no code on the result is an ordinary counted try.
- `backupsnapshot-handover-8710.test.js`: a structured 429 with a neutral sentence gives code and status and keeps no
  manifest; a structured 409 beside a sentence saying 504 is decided by the 409; an older tunnel's sentence still
  gives code and status; a structured refusal with no code takes the sentence's; a structured 409 with a neutral
  sentence is not retryLater; the chunk grant's 413 reaches the result with its code and status; an uploader given
  in deps that returns only a sentence's 504 still keeps the manifest; a lost answer has neither and keeps it.
- `backupupload.test.js`: `refusalOfAnswer` field by field (structured, disagreeing, structured without a code,
  sentence only, nothing).
- Controls: the two behaviour tests fail against main's three product files; taking the sentence fallback out for a
  structured refusal without a code turns the no-code arms red.

## Weakest premise

That every refusal reaching the sender's final-or-retry decision passes through `askSigned` (both upload paths
`Object.assign` its `out`). A future failure path built elsewhere with only a sentence would read as "no code", an
ordinary counted try. `lostAnswer` keeps a sentence fallback for exactly that case; the sender does not, by design
(the card asks that its decision not follow wording). Would change it: a refusal source that bypasses `askSigned`.
