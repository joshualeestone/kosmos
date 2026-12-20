# wnlines-0868: What's New for 0.8.68

Finished means: release/whats-new-pool.json holds the highlights a person notices from what merged since the 0.8.67 pin
(85cc959147), and web/whats-new.json is built from it by `tools/whats-new-pool.js build 0.8.68`. The same file
records that prod serves 0.8.67 on Mac and Windows (tool output; Baron's dropped wnpool-0868 wrote the same).

Rule (Splinter, 12-19 20:19): nothing behind an off switch; only what a person sees on a default board in 0.8.68.

Chosen:
- #11535 and #11532 (rank 1, every platform): Kosmos's line in an agent's direct conversation while its memory is nearly
  full (auto-save on or off), and its note in the agent's project rooms when auto-save, on by default, first asks it.
- #11534 (rank 2, tagged mac): a permission question read off a Claude agent's screen shows its age in Tasks. Tagged
  because the Windows reading was not confirmed here; a Windows or Linux person is told nothing, which is the safe side.

Left out, and why:
- #11471 (#11545, #11555) the marketplace: off until Josh says yes to on by default (#11117).
- #11533, #11558, #11559, #11563, #11564: commands and lines agents read, not a person's screen.
- #11529 and #11265: a rare sign-in race, with nothing new to see. #11514: start-up recovery behind the scenes.
- #11536 (iPhone Restart) and the iPhone tests: they ship with an iPhone build.
- The other merges are tests and tools.

Weakest premise: the Windows side of #11534 was not confirmed, hence the mac tag. The line says "can now show" because a
very long turn, or a held screen reading, gives no age (known gaps in screenwait-11534.md).
