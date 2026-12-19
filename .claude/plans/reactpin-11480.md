# reactpin-11480: a reaction on the newest message stays above the composer

Card: kosmos#11480 (Josh 2026-12-18 11:59, Mac app).

## Finished looks like
A reader at the newest message who reacts to it sees the whole message, its reaction and the avatar above the
composer, without scrolling, in a direct conversation and a project room, in Chromium and WebKit. A reader back in the
conversation is not moved by a row growing below them.

## Cause
holdFloorOnResize re-pinned only when the scroll box resized. A row growing in place (a reaction, a reply count, a
delivery line) changes no box size, so nothing re-pinned and the new height went under the composer.

## Change
The ResizeObserver that watched pictures for #11094 also observes each [data-mid] row. A size change at the floor
pins to the bottom; anywhere else it runs the existing putReaderBack.

## Checks
New render-reactpin-11480 (Chromium and WebKit), registered in tools/browser-checks.sh and the README. Main's page
fails it (27 px under the box in the DM, 15 px in the room).
