# manipcheck-5683: an on-device check for an agent being manipulated (kosmos#5683 slice 3)

Assigned by Splinter 2026-10-09 09:17; agreed with Ice Cream Kitty (slice 1 owner) 09:18. Built on her branch
agentevents-5683 (a3a0e8141): one transcript pass, her scanText, her route and event shape.

## Finished looks like
When the org's policy turns the check on, the work Kosmos reads its agents' transcripts (the same pass that finds
refusals) and, when a tool result an agent received carries an instruction-like injection or an ask to send something
out, sends an event through Kitty's route. The event has the same shape as hers: `rule: 'manipulation-check'`,
`targetClass` a fixed category, and `sessionRef` and `toolUseRef` so the company can open the conversation (Josh 08:41;
the content view #5686 logs who looked). Never the matched text. Off unless the org turns it on.

## Plan
1. engine/agentevents.js:
   - **scanText:** the refusal check stays on error results only; the manipulation check runs on every tool result's
     text (Kitty's loop skipped non-errors early) when ctx.manipulationCheck.
   - **Categories:** 'injected-instruction' (text addressed to the model: ignore or override previous instructions, a
     new-instructions block, a fake system or role marker) and 'exfiltration-ask' (an ask to send, post or upload a
     token, key, password, credential or secret). At most one event per tool result, with exfiltration first.
   - **tick:**
     - the gate is `orgpolicy.inForce().manipulation_check.enabled === true`;
     - when on, every agent this work Kosmos knows (register.survey, not removed) is read;
     - when off, only token-only agents, as before;
     - refusal events stay token-only agents' only.
2. Tests: the categories with near-miss controls, the gate both ways, the scope both ways, and refusal events unchanged.
3. The coordinator whitelist (AGENT_RULES, AGENT_TARGETS) gets the new values in the relay branch for slice 2. The
   board sends nothing of this kind until the org turns it on, which needs the coordinator side.

## Decided (overturn in one line)
- **Scope:** all agents of the work Kosmos, not only token-only ones. Manipulation is not tied to the company's rules,
  and Josh 08:41/08:43 say the company owns all work content.
- **Off by default.** The card says optional and org-enabled; the switch is a field in the signed org policy.
- **Pattern matching, not a model call:** cheap, on-device, deterministic. Its false positives are flags for a person
  to look at, never an action.

## Built (on Kitty's 32c4e1fb3, which drops a batch the coordinator refuses as unreadable)
- engine/agentevents.js:
  - `manipulationOf` (the two categories, exfiltration first);
  - `scanText` reads every result for the check, and error results for refusals;
  - `tick`: the policy gate (`manipulationCheckOn`), all agents when on, refusals token-only only.
- **The shared queue (Kitty's note).** Refusals go first in each send. Exactly the sent events leave the queue: a batch is no longer a prefix, so it is removed by identity, session and tool use, for a send and for a refused batch alike. A full queue sheds the oldest flags before any refusal.
- engine/manipcheck-5683.test.js:
  - 5 tests: the categories with near-miss controls; the scan with the check on and off; the gate; the scope; the queue order and the cap.
  - Kitty's 10 still pass.
  - Mutations red: no refusal priority, prefix removal, a cap that sheds refusals, the check ignoring the gate, all agents read when off, non-token-only refusals sent, a loosened gate, and injection ranked before exfiltration.

## Functions of Kitty's changed (as she asked to be told)
- `scanText`: the loop no longer skips non-error results; the refusal check is unchanged on errors.
- `tick`: the agent list, the ctx fields, the pending cap, the batch order, and the removal by identity.
