# wsratio-5727: the instructionadds linear-time ratio checks alternate their goes (kosmos#5727)

## Finished looks like
- Both "review 12 ... handled in linear time" checks still go red on a quadratic trim (`replace(/\s+$/, '')`).
- A slow stretch on a busy runner cannot land on one side of the ratio only.

## What was live
Red on a Windows shard (run 47447968001, PR #9846): "a long run of whitespace in the file cost 78.0 ms of work,
the same length of letters 16.0 ms". The five letters goes all ran before the five whitespace goes, and the file arm
was 2 cycles a go, a few Windows CPU-time steps (about 15.6 ms each).

## Decision
Alternate letters and whitespace goes (least of five each, unchanged), 6 cycles a go for the file arm (as the text arm
already had), and a red message that prints every go in order, so the next red says whether the cost is real (all five
whitespace goes high) or noise (scattered). Each go is one CPU reading (not one a cycle), with setUp inside it, so
Windows rounds a go once. Line (4) and floor (16 ms) unchanged.

Rejected: raising the line above 4 (weakens the check); a doubling test, N vs 2N whitespace (a bigger rewrite of a
check merged three days ago, for a red seen once).

Weakest part: not shown on Windows. Whether the 78 ms was a slow stretch or a real Windows cost of 30000 short lines,
I cannot tell from one red; if it is real, this change will go red again there and the next step is the doubling test.

## Evidence (this Mac, load 20 to 50)
- Quadratic mutant: mine red 2123 vs 36.6 ms (file) and 647 vs 69 ms (text); main's red too (701 vs 24, 638 vs 72).
- Unmutated: green 3 of 3. Time for the two checks: about 9 s, main's about 7 s.

## Closing
The PR addresses #5727 for this test; the card's instance is reasoned closed, not shown closed, until a Windows CI run
of the merged head is green on both arms. If one goes red, its message says which explanation holds.
