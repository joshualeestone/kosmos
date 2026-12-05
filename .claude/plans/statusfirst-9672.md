# statusfirst-9672: the first status poll goes out before the start-up reads

kosmos#9672 slice 3. After slice 2 (#9972) the rail waits only on the first /api/status, which queued behind about
forty start-up reads. Ask for it right after the avatar bundle; the first tick() takes that answer once, and only
after the bundle has settled (capped at 1.5 s) so the first paint draws from the bundle. Later polls are unchanged; the
first tick's limit aborts the early request too.

Tests: web.statusfirst-9672.test.js; browser check render-avatar-bundle-9672 extended (status before roles).

Weakest premise: that no other code path calls tick() before the end-of-script call, so poll 1 is always the one that
takes the early answer. Review round 1 read every caller and found none.
