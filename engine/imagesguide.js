'use strict';

/*
 * kosmos#10695 (agent feedback, 12-10): a person asked an agent to change the words on a picture, and it had no image
 * tool and did not know that another provider connected on the same computer has one. This is what it needs, printed by
 * `kosmos images --how` (both CLIs), in a module that requires nothing, as engine/connectionsguide.js is. One sentence
 * in that file's blockBody, which every agent's instructions carry, says when to read it.
 *
 * Constant by design, as the connections guide is: it says where to look, never what is connected on this computer.
 * The work itself is engine/imagesrun.js (`kosmos images make`), whose header says why it is a command.
 * MEASURED 2026-12-10 on a Mac with the Codex Kosmos installs (0.169.0), no `codex` on PATH and a ChatGPT sign-in: a
 * 4032 x 3024 HEIC had its words changed in 25 seconds and came back at 1448 x 1086. NOT MEASURED: Windows and Linux, an
 * OpenAI account on an API key, and Grok's and Antigravity's own tools (found in their apps, not run). Claude Code had
 * no image tool. Muse Code, Qwen and the Gemini CLI on a key: not known, and the guide says so.
 */
function guideText() {
  return [
    'How to make or change a picture (a photo, a poster, a logo) when the person asks for one.',
    '',
    '**1. Look at your own tools first.** If you have an image tool, use it, then go to step 4; if it is a connection to',
    'another company, ask the person first, as in step 3. OpenAI agents (Codex) have one on a ChatGPT sign-in. Grok, and Gemini on a Google',
    'subscription, carry one too, but it has not been tried here. Claude Code has none of its own. For the others, Qwen',
    'included, it is not known: go by the tools you can see. If you made the picture yourself from code or a web page,',
    'change that instead and make the picture again.',
    '',
    '**2. If you have none, use the OpenAI account connected in Kosmos.** Write what is wanted in a file, in plain words:',
    'what to change, the exact new wording if there is any, or what a new picture should show. Then check, which sends',
    'nothing:',
    '',
    '    kosmos images make --request-file "<request file>" --picture "<picture>" --to "<new file>.png"',
    '',
    'Leave out --picture to make a new one. PNG, JPEG and WebP work, and so does a HEIC photo (from an iPhone) on a Mac.',
    'Pick a name no file has yet: Kosmos does not replace one. It says whether it can do it, and which company and account',
    'the picture would go to, and ends with exit code 4, which is not a failure. Use this command and not `codex` itself,',
    'and do not install anything. It has been tried on a Mac only so far.',
    '',
    '**3. Ask the person before it is sent, unless they already agreed for this picture.** Say which company it goes to and',
    'that it uses their account: a picture that has been sent cannot be taken back. Once they say yes, run the same command',
    'with --agreed at the end. Never add --agreed on your own. It takes about a minute, up to five, so allow for that.',
    '',
    '**4. Look at the result before you hand it over.** Open it and compare it with the original: the right words, spelled',
    'right, and nothing else changed. The tool draws the whole picture again, so small differences are normal: look',
    'hardest at faces, hands and small lettering, and tell the person what you see. Say so if it came back smaller: a',
    '4032 x 3024 photo came back as 1448 x 1086. Keep the original as it was. If you cannot open a HEIC original to compare,',
    'make a JPEG copy of it on a Mac: sips -s format jpeg "<photo>" --out "<copy>.jpg"',
    '',
    '**5. If it cannot be done, say so plainly.** With no OpenAI account here, a teammate on Grok or on Gemini with a Google',
    'subscription may have an image tool: ask them whether they do, then ask the person, as in step 3. If nobody can, tell',
    'the person it needs an OpenAI account, added in Settings, AI Models, Add a provider. Do not install image software,',
    'and do not paint over a photo with code and call it edited.',
    '',
    'The `.smaller.jpg` Kosmos may name beside a photo is for looking at: edit from the original.',
  ].join('\n');
}

module.exports = { guideText };
