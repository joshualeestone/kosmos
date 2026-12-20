# maskpath-1030: a key with a slash in it, and a file path, told apart

Card: kosmos-relay#1030, section 1 (private). Keep the detail there; this repo is public.

## What changes (engine/secretmask.js)
1. `slashKey`: tells a base64 key that holds slashes from a file path, by whether its pieces read as folder names.
   `looksLikeSecretValue` uses it, so a value beside a telling name is judged by shape and not by its first character.
2. `JSON_KEY`: `secretAccessKey`, the name an AWS or R2 key has in JSON and in code, is a telling name, for a value that
   itself has the shape of a key.
3. `BARE_SLASH_KEY`: the AWS secret key shape (exactly 40 base64 characters, standing alone) with a slash first or two
   together.

All three hold with `{ plain: true }` (the backup) and without (the callers that hide text from view).

## Decided
- **Narrow on purpose.** A false alarm in a backup stores a text file with the value replaced by dots, so a restored file
  would be silently changed, and leaves a binary file (a picture, a PDF) out. Each rule was measured on real text
  files: 72,696 of them, where the only text newly masked was a made-up key in `engine/knownsecrets.test.js`.
- **The names that were telling before are judged as before.** An earlier draft exempted `env.NAME` beside every name;
  that let a line through that is masked today, so it is gone. `secretAccessKey` judges its own value instead.
- **Two pieces that do not read as folder names, or one of 14 or more characters.** One odd piece of any length read
  ordinary paths as keys (Xcode16Beta2, OAuth2Client). The wider rule costs about 1 in 650 of the keys that start with a slash.
- **Not judged in this change:** a key inside a URL, and a key with digits in fewer than two places. Tightening those
  costs false alarms on ordinary links and names. Recorded on the card.
- Rejected: dropping the path exemption for every run that starts with a slash. Links with a document id in them, and
  real paths, would be read as keys wherever they stand.
- Accepted: a link's path with a random id of 14 or more characters in it (/d/ID/edit) is read as a key when it stands
  beside a telling name (`password: /d/ID/edit`). Nothing tells that id from a key, and the name says it is one.
- Weakest point: a path of 32 or more characters with no dot, dash or space in it, beside a telling name (or exactly 40
  characters anywhere), that holds a random-looking folder name of 14 or more characters reads as a key.

## Tests
`engine/secretmask-slashkey.test.js`: each rule both ways, with made-up values.
