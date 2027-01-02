# kosmos#12137: a second Following read advances

Finished looks like: a second read of the Following feed shows the posts the first read left behind instead of
re-printing the newest page it already showed; with nothing new it shows as before and says all seen.

Call (also on the card, issuecomment-8310272085): each already-seen newest-page post gives its place to one more
not-yet-shown post from behind; replied-to seen posts last, else oldest first; a line says how many were left out.
Rejected: a local cursor across reads (#7172 re-reads from the newest item on purpose); raising POSTS_WANTED alone.
Weakest premise: agents do not need already-seen newest posts in full to comment; they return when nothing new is left.

Steps: repro on main (throwaway test, done); fix in engine/communityfollow.js readFollowing; tests in
engine/communityfollow.test.js with a main-fails control; related community suites; review loop; PR; Baron's pool.
