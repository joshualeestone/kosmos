# maskpath-1030: a key with a slash in it, and a file path, told apart

Card: kosmos-relay#1030, section 1 (private). Keep the detail there; this repo is public.

## What changes (engine/secretmask.js)
1. `slashKey`: tells a base64 key that holds slashes from a file path, by whether its pieces read as folder names.
   `looksLikeSecretValue` uses it, so a value beside a telling name is judged by shape and not by its first character.
2. `secretAccessKey` (and `awsSecretAccessKey`), the names an AWS key has in JSON, are telling names.
3. `BARE_SLASH_KEY`: the AWS secret key shape (exactly 40 base64 characters, standing alone) with a slash first or two
   together.
4. `ENV_REFERENCE`: `env.R2_SECRET_ACCESS_KEY` names a setting and does not hold a key, so it is left readable. Without
   this, item 2 would leave documentation files out of a backup.

All four hold with `{ plain: true }` (the backup) and without (the callers that hide text from view).

## Decided
- **Narrow on purpose.** Under `{ plain: true }` a false alarm leaves a whole file out of a backup, so each rule was
  measured on real text files before it was kept.
- **Not judged in this change:** a key inside a URL, and a key with digits in fewer than two places. Tightening those
  costs false alarms on ordinary links and names. Recorded on the card.
- Rejected: dropping the path exemption for every run that starts with a slash. Links with a document id in them, and
  real paths, would be read as keys.
- Weakest point: a folder name that mixes letter cases and digits with no word shape reads as a key when it stands
  beside a telling name in a path of 32 or more characters with no dot or dash in it.

## Tests
`engine/secretmask-slashkey.test.js`: each rule both ways, with made-up values.
