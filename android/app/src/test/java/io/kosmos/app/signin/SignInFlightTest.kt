package io.kosmos.app.signin

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** kosmos#8046 (shell-to-main review, iteration 2): an answer that lands after the screen that asked for it is gone
 *  is still taken, once, by the screen showing then. */
class SignInFlightTest {
    private val flight = SignInFlight(CoroutineScope(SupervisorJob() + Dispatchers.Unconfined))
    private val done = NativeSignIn.Outcome(NativeSignIn.Screen.Email, error = "x")

    @Test fun anAnswerOutlivesTheScreenThatAskedAndIsTakenOnce() {
        val answer = CompletableDeferred<NativeSignIn.Outcome>()
        // The screen that asked, with its own scope, goes away (a recreation) while the request is out.
        val screenScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        flight.run { answer.await() }
        screenScope.cancel()
        assertTrue("out", flight.pending)
        assertNull(flight.landed.value)
        answer.complete(done)
        assertFalse(flight.pending)
        val l = flight.landed.value
        assertEquals("the next screen takes it", done, flight.take(l))
        assertNull("and only once", flight.take(l))
        assertNull(flight.landed.value)
    }

    @Test fun anOlderLandingIsNotTakenOverANewerOne() {
        flight.run { done }
        val first = flight.landed.value
        val second = NativeSignIn.Outcome(NativeSignIn.Screen.Email, error = "y")
        flight.run { second }
        assertNull("the first was replaced", flight.take(first))
        assertEquals(second, flight.take(flight.landed.value))
    }

    /** Round 9 review: an answer nobody took within a minute is dropped, not applied to a later sign-in screen. */
    @Test fun aStaleAnswerIsNotApplied() {
        var clock = 1_000L
        val f = SignInFlight(CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)) { clock }
        f.run { done }
        clock += SignInFlight.MAX_AGE_MS
        assertEquals("a minute is still in time", done, f.take(f.landed.value))
        f.run { done }
        clock += SignInFlight.MAX_AGE_MS + 1
        assertNull("too old", f.take(f.landed.value))
        assertNull("and gone", f.landed.value)
    }

    /** Iteration 6 review: a request that throws lands as "could not reach Kosmos+", never ends the app. */
    @Test fun aThrowingRequestLandsAsUnreachable() {
        flight.run { throw IllegalStateException("a bug") }
        assertFalse("no longer pending", flight.pending)
        assertEquals(NativeSignIn.Outcome(NativeSignIn.Screen.Email, NativeSignIn.unreachable), flight.take(flight.landed.value))
    }

    /** Iteration 3 review: a 429's wait and "Sent again." are set by the screen that takes the answer, never written
     *  by the request into the screen that asked (gone after a recreation). */
    @Test fun aRequestWritesNoScreenStateOfItsOwn() {
        val src = java.io.File("src/main/java/io/kosmos/app/signin/NativeSignInScreen.kt").readText()
        assertTrue("apply sets the wait", src.contains("outcome.cooldown?.let { cooldown = it }"))
        assertTrue("and the line", src.contains("outcome.notice?.let { notice = it }"))
        val requests = Regex("""request \{(.*?)\n        \}""", RegexOption.DOT_MATCHES_ALL).findAll(src).map { it.groupValues[1] }.toList()
        assertTrue("found the requests", requests.size >= 12)
        // An assignment, not a named argument (which follows "(" or ","): `if (x) notice = ...` is caught too.
        // Iteration 6 review: every piece of screen state, not only the two iteration 3 found.
        val assigns = Regex("""(?<![(,]\s{0,40})\b(cooldown|notice|password|code|reviewDoor|reviewAsked|screen|busy|error) =(?!=)""")
        assertTrue("control: the old shape is caught", assigns.containsMatchIn("""if (ok) notice = "Sent again.""""))
        assertTrue("control: the review writes are caught", assigns.containsMatchIn("if (closed) { reviewDoor = false; reviewAsked = false }"))
        assertTrue("control: a code clear is caught", assigns.containsMatchIn("\n            code = \"\"\n"))
        assertFalse("control: a comparison is not", assigns.containsMatchIn("outcome.error == null"))
        assertFalse("control: a named argument is not", assigns.containsMatchIn("x.copy(cooldown = 1,\n    notice = null)"))
        for (r in requests) assertFalse(r, assigns.containsMatchIn(r))
    }
}
