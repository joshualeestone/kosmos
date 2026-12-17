# runsasyou-10228: the Add a provider dialog drops the line about what an agent can read

**Finished looks like:** the dialog goes from its intro straight to the Provider menu, and the privacy policy carries the sentence.

**Why:** Josh, 2026-12-17 10:21: nothing in the app a person does not need in order to use it. Splinter ruled the same morning (#10228) that this sentence
moves to the privacy policy. It is in chaoskosmos-site PR #270, which waits on Josh's yes.

**The call:** this does not wait for that PR. Nothing in the app depends on it, and the ruling is made.

**Weakest premise** (Splinter's): that nobody needs this at the moment of connecting. If someone is surprised by it, it comes back as one short line.

**Not here:** the intro above it, which goes with the Bedrock branch (#9760), because that branch rewrites it.

## Second change: the saved box in the same dialog

Seen while retaking the Bedrock pictures: in dark the check mark is nearly invisible (a fixed dark brown on a dark wash), for every provider that ends on
this box. It now uses the colour that follows the theme. The box also lines up with Close instead of floating in the middle, and a title with
nothing under it (Bedrock's, from #9760) sits level with the mark.
A long email in it now wraps on a phone. `render-settings-openai-goldbox.js` checks all of this, and fails on main.
