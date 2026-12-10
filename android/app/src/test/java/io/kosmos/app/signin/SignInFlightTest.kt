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
        // The screen that asked, with its own scope, goes away (a rotation) while the request is out.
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
}
