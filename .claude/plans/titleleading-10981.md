# titleleading-10981: a wrapped task heading's lines no longer sit tight (the last kosmos#10981 follow-up)

## Problem
On a task's own page the title heading (#tk-title) has 22px text in the 20px line box `.panel h2` sets for 15px text,
so a title that wraps (made possible by #10981: a long title, or a pasted address) set its lines tight (0.91).

## Change
- web/index.html: `.pjtitle #tk-title { line-height: 1.2; }`, the treatment #3438 gave the project name. A one-line
  title's box also grows, 20px to 26.4px, so the line under it sits about 6px lower.
- render-titlewrap-10981 W5: line height at least 1.15 times the text size. Red on main (20 under 22) at both widths,
  green with the rule (26.4).
- mobile-shots.js: task-longtitle-10981, a throwaway project whose task title wraps, for the design shots.

## Not done here
Round 3's optional nits: one getComputedStyle read in the check's helper; W5 printing `lines`; throwawayProjectGone
deleting every same-named project (the rollup screen shares that gap).
