'use strict';

/*
 * kosmos#10695 (agent feedback, 12-10): a person asked an agent to change the words on a picture, and it had no image
 * tool and did not know that another provider connected on the same computer has one. This is what it needs, printed by
 * `kosmos images --how` (both CLIs), in a module that requires nothing, as engine/connectionsguide.js is. One sentence
 * in that file's blockBody, which every agent's instructions carry, says when to read it.
 *
 * Constant by design, as the connections guide is: it says where to look, never what is connected on this computer.
 * MEASURED 2026-12-10 on a Mac: the Codex command below (0.149.1, a ChatGPT sign-in) changed the words on a 900 x 600
 * sign in 55 seconds, with a space in the folder's path and quotes and a $ in the request. With the request in the
 * command and stdin left open, as an agent's shell can leave it, Codex had not answered in 150 seconds. A 4032 x 3024 picture came
 * back at 1448 x 1086; `sips` made the full-size JPEG from a HEIC. NOT MEASURED: the command on Windows or Linux, an
 * OpenAI account on an API key, and Grok's and Antigravity's own tools (found in their apps, not run). Claude Code had
 * no image tool. Muse Code and the Gemini CLI on a key: not known, and the guide says so.
 */
function guideText() {
  return [
    'How to make or change a picture (a photo, a poster, a logo) when the person asks for one.',
    '',
    '**1. Look at your own tools first.** If you have an image tool, use it, then go to step 4. OpenAI agents (Codex) have',
    'one. Grok, and Gemini on a Google subscription, carry one too, but it has not been tried here. Claude Code has none',
    'of its own. For the others it is not known: go by the tools you can see. If you made the picture yourself from code',
    'or a web page, change that instead and make the picture again.',
    '',
    '**2. If you have none, find who does.** `kosmos accounts` shows the providers set up on this computer, and',
    '`kosmos agent list` shows each agent\'s model. Either a teammate on one of the providers above does it (ask',
    'them first whether they have an image tool: the list cannot show it), or you use the person\'s OpenAI account yourself',
    '(step 3). None of this sends the picture, so do it before you ask the person. An account it calls not',
    'signed in will not work, and one it calls not confirmed may not: say so if it is the only one.',
    '**Ask the person first, unless they already agreed for this picture:** say which company the picture will be sent',
    'to, and that it uses their account with it. A picture that has been sent cannot be taken back.',
    '',
    '**3. Through Codex, when OpenAI is set up here.** `codex login status` says whether it is signed in. Write the',
    'request in a file, so nothing in it can be read by your shell, with your file tool:',
    '',
    '    Use your image tool to edit the attached picture: <what to change>. Change nothing else.',
    '    Save the result as <a new name>.png in the current folder, at the size the tool gives you. Install nothing.',
    '    If you have no image tool, say so and stop.',
    '',
    'Make a new, empty folder for <folder>: Codex can change anything in the folder you give it, so never give it the',
    'person\'s project. Then run this, with full paths (tried on a Mac; not yet on Linux or Windows). On a Mac or Linux:',
    '',
    '    codex exec --skip-git-repo-check --ephemeral -s workspace-write -C "<folder>" -i "<picture>" -- - < "<request file>"',
    '',
    'In PowerShell, which has no `<`:',
    '',
    '    Get-Content -Raw "<request file>" | codex exec --skip-git-repo-check --ephemeral -s workspace-write -C "<folder>" -i "<picture>" -- -',
    '',
    'Give it the request this way and not in the command: with nothing given to it, Codex can wait for input forever.',
    '',
    'Then copy the result to where it belongs, under a name no file there has yet.',
    'To make a new picture, say "make a picture of" in the request and leave out `-i "<picture>"`.',
    'It takes about a minute. `codex` can be signed in to one account while Kosmos uses another: if it says it is not',
    'signed in, ask an OpenAI teammate instead, and never sign it in yourself.',
    '',
    '**4. Look at the result before you hand it over.** Open it and compare it with the original: the right words, spelled',
    'right, and nothing else changed. The tool draws the whole picture again, so small differences are normal: look',
    'hardest at faces, hands and small lettering, and tell the person what you see. Check its size too: it can come back',
    'smaller or larger (a 4032 x 3024 photo came back as 1448 x 1086). If it is smaller, say so.',
    'Keep the original as it was.',
    '',
    '**5. If nothing set up here can do it, say so plainly.** Tell the person that making or editing a picture needs an OpenAI,',
    'Grok or Google Gemini (Google subscription) account, added in Settings, AI Models, Add a provider. Do not install',
    'image software, and do not paint over a photo with code and call it edited.',
    '',
    '**A HEIC photo (from an iPhone).** If a tool cannot open it, make a full-size JPEG. On a Mac nothing needs',
    'installing: `sips -s format jpeg "photo.heic" --out "photo.jpg"`. The `.smaller.jpg` Kosmos may name beside a photo',
    'is for looking at: edit from the original or this full-size JPEG. On Windows or Linux, if nothing already there',
    'opens it, ask the person to send the photo as a JPEG.',
  ].join('\n');
}

module.exports = { guideText };
