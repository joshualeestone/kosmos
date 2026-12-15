# artcorners-11201: no white corners around the marketplace's pictures (kosmos#11201)

## Done when
No icon, tile or cover in the store or on a team's page shows the pale corners its file was cut with, in either engine,
at any size the store draws it, and a check fails if one comes back.

## Decisions
- Draw each picture a little larger than the frame that clips it: icons 6%, shelf tiles 2%, the tile on a team's page 3%,
  covers 1%. Each is the least that measured clean, because covers have words near their edges.
- Rejected: repainting the corners in the picture files. The art is the other models' work and stays as they made it.
- The pictures on a team's page gained a frame of their own (.mkd-shot), since a picture cannot clip itself.
- Weakest premise: the figures fit today's 44 sets of art. New art cut with rounder corners would show again; the check
  reads every file in the page's table, so it would fail.
- Two pictures are named in the check as pale by design (Refund Desk's icon, Billing Reconciliation's cover).
