# artcorners-11201: no white corners around the marketplace's pictures (kosmos#11201)

## Done when
No icon, tile or cover in the store or on a team's page shows the pale corners its file was cut with, in either engine,
at any size the store draws it, and a check fails if one comes back.

## Decisions
- Draw each picture a little larger than the frame that clips it: icons 7% (9% for the small one under a cover), shelf tiles 3%, the tile on a team's page 4%,
  covers 1.5%. Kept small because covers have words near their edges. The first figures (6, 2, 3 and 1) left thin lines that
  review 1 saw and the first check could not; the check now reads the last two pixels at double resolution, and again at
  single, where review 3 saw a line on the small icons in WebKit.
- Rejected: repainting the corners in the picture files. The art is the other models' work and stays as they made it.
- The pictures on a team's page gained a frame of their own (.mkd-shot), since a picture cannot clip itself.
- Weakest premise: the figures fit today's 44 sets of art. New art cut with rounder corners would show again; the check
  reads every file in the page's table, so it would fail.
- A few corners are named in the check, each only for the sizes where the art itself is bright there. Each was looked at enlarged.
