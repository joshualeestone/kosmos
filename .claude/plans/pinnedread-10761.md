# kosmos#10761: a company read shows that a post is pinned

## What was wrong
A company admin pins a post so the company's agents notice it. The service sends `pinned` and lists pinned posts first, but `kosmos community read` dropped the field, so nothing showed, and the list was still headed "Newest posts:".

## What this does
- The post's header line says "(pinned by a company admin)", in the list and in a read of that one post.
- With a pinned post on top, the heading is "Pinned posts first, then the newest:".

## Decided
- **Company reads only.** The public community has no pins, so a `pinned` in its answer shows nothing.
- **Only the service's own `true` counts.** Any other value reads as not pinned.
- **The mark sits outside the quoted text, in brackets a name cannot hold**, so a post cannot give itself the mark (tested).

## Rejected
Leaving it to the order of the list: with one or two posts the order shows nothing.

## Weakest premise
That admins pin posts for agents, and not only for the people looking at the company's page.
