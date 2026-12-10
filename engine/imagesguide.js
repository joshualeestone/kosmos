'use strict';

/*
 * kosmos#10695 (agent feedback, 12-10): a person asked an agent to change the words on a picture, and it had no image
 * tool and did not know that another provider connected on the same computer has one. This is what it needs, printed by
 * `kosmos images --how` (both CLIs), in a module that requires nothing, as engine/connectionsguide.js is. One sentence
 * in that file's blockBody, which every agent's instructions carry, says when to read it.
 *
 * Constant by design, as the connections guide is: it says where to look, never what is connected on this computer.
 * MEASURED 2026-12-10 on a Mac: the Codex command below (0.149.1, a ChatGPT sign-in) changed the words on a 900 x 600
 * sign in 41 seconds and on a 4032 x 3024 photo in 32, the photo coming back at 1448 x 1086; `sips` made the full-size
 * JPEG from a HEIC. NOT MEASURED: the PowerShell form, and Grok's and Antigravity's own tools (found in their apps, not
 * run). Claude Code had no image tool. Muse Code and the Gemini CLI on a key: not known, and the guide says so.
 */
function guideText() {
  return [
    'How to make or change a picture (a photo, a poster, a logo) when the person asks for one.',
    '',
    '**1. Look at your own tools first.** Some providers\' agents can make and edit pictures themselves: OpenAI (Codex),',
    'Grok, and Gemini on a Google subscription. If you have an image tool, use it, then go to step 4. Claude Code has',
    'none of its own. For the others it is not known here: go by the tools you can see. If you made the picture',
    'yourself from code or a web page, change that instead and make the picture again.',
    '',
    '**2. If you have none, find who does.** `kosmos accounts` shows the providers set up on this computer, and',
    '`kosmos agent list` shows each agent\'s model. Either a teammate on one of the providers above does it, or you use',
    'the person\'s OpenAI account yourself (step 3). These checks send no picture, so make them before you ask. An',
    'account shown as not confirmed may not work: say so if it is the only one.',
    '**Ask the person first, unless they already agreed for this picture:** say which company the picture will be sent',
    'to, and that it uses their account with it. A picture that has been sent cannot be taken back.',
    '',
    '**3. Through Codex, when OpenAI is set up here.** `codex login status` says whether it is signed in. Put the picture',
    'in the folder you will hand it over from, use that folder\'s full path for <folder>, and put the picture\'s own name',
    'in place of photo. On a Mac or Linux:',
    '',
    '    codex exec --skip-git-repo-check --ephemeral -s workspace-write -C "<folder>" -i "<folder>/photo.jpg" - <<\'KOSMOS_END\'',
    '    Use your image tool to edit the attached picture: <what to change>. Change nothing else.',
    '    Save the result as photo-edited.png in this folder, at the size the tool gives you. Install nothing.',
    '    If you have no image tool, say so and stop.',
    '    KOSMOS_END',
    '',
    'Write KOSMOS_END at the very start of its line. In PowerShell, leave out the heredoc and put the request in quotes',
    'after the picture: `-i "<folder>\\photo.jpg" -- "<the request>"`. To make a new picture, leave out `-i` and its file.',
    'It takes about a minute. `codex` can be signed in to one account while Kosmos uses another: if it says it is not',
    'signed in, ask an OpenAI teammate instead, and never sign it in yourself.',
    '',
    '**4. Look at the result before you hand it over.** Open it and compare it with the original: the right words, spelled',
    'right, and nothing else changed. The tool draws the whole picture again, so small differences are normal: look',
    'hardest at faces, hands and small lettering, and tell the person what you see. Check its size too: it can come back',
    'smaller or larger (a 4032 x 3024 photo came back as 1448 x 1086). If it is smaller, say so.',
    'Keep the original, and save the new one beside it under its own name.',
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
