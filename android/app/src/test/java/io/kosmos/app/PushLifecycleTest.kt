package io.kosmos.app

import io.kosmos.app.push.PushLifecycle
import io.kosmos.app.push.PushLogic
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 (shell-to-main review, iteration 7): start and stop driven through a fake Firebase and coordinator on a
 * queue that runs in order, as the app's one push thread does. Robolectric for android.util.Log.
 */
@RunWith(RobolectricTestRunner::class)
class PushLifecycleTest {
    private class Lane(var answer: PushLogic.Outcome? = PushLogic.Outcome.OK, var tokenFails: Boolean = false) : PushLifecycle.Fcm {
        val calls = mutableListOf<String>()
        val queue = ArrayDeque<Runnable>()
        val lifecycle = PushLifecycle({ queue.addLast(it) }, this)
        private var token = "t1"
        fun drain() { while (queue.isNotEmpty()) queue.removeFirst().run() }
        override fun setAutoInit(on: Boolean) { calls += "auto $on" }
        override fun token(): String { if (tokenFails) error("no token"); calls += "token $token"; return token }
        override fun deleteToken() { calls += "delete $token"; token = "t" + (token.drop(1).toInt() + 1) }
        override fun register(session: String, token: String): PushLogic.Outcome? { calls += "register $session $token"; return answer }
        var unregisterFails = false
        override fun unregister(session: String?, token: String) { calls += "unregister $session $token"; if (unregisterFails) error("no answer") }
    }

    @Test fun aSignInRightAfterASignOutRegistersTheNewTokenNotTheDeletedOne() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain(); l.calls.clear()
        l.lifecycle.stop("a")
        l.lifecycle.start("b")   // queued before the stop has run
        l.drain()
        assertEquals(listOf("auto false", "unregister a t1", "delete t1", "auto true", "token t2", "register b t2"), l.calls)
    }

    @Test fun aRegisteredSessionIsNotSentAgainInTheSameProcess() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain()
        l.lifecycle.start("a"); l.drain()
        assertEquals(1, l.calls.count { it.startsWith("register") })
    }

    @Test fun onlyARetryNoAnswerOrErrorIsTriedAgain() {
        for ((answer, again) in listOf(PushLogic.Outcome.RETRY to true, null to true,
            PushLogic.Outcome.REFUSED to false, PushLogic.Outcome.SESSION_REJECTED to false)) {
            val l = Lane(answer)
            l.lifecycle.start("a"); l.drain()
            l.lifecycle.start("a"); l.drain()
            assertEquals("$answer", if (again) 2 else 1, l.calls.count { it.startsWith("register") })
        }
        val l = Lane(tokenFails = true)
        l.lifecycle.start("a"); l.drain()
        l.tokenFails = false
        l.lifecycle.start("a"); l.drain()
        assertEquals(1, l.calls.count { it.startsWith("register") })
    }

    /** Round 9 review: a stop with nothing sent in this process asks Firebase for no token (that would make one). */
    @Test fun aStopWithNothingSentAsksForNoTokenAndStillDeletes() {
        val l = Lane()
        l.lifecycle.stop("a"); l.drain()
        assertEquals(listOf("auto false", "delete t1"), l.calls)
    }

    /** A refreshed token that did not register lets the same session's next start send again (tokenChanged). */
    @Test fun retryNextLetsTheSameSessionSendAgain() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain()
        l.lifecycle.retryNext()
        l.lifecycle.start("a"); l.drain()
        assertEquals(2, l.calls.count { it.startsWith("register") })
    }

    /** A refreshed token is the one a later stop names. */
    @Test fun aStopNamesTheRefreshedToken() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain(); l.calls.clear()
        l.lifecycle.refreshed("t9")
        l.lifecycle.stop("a"); l.drain()
        assertEquals(listOf("auto false", "unregister a t9", "delete t1"), l.calls)
    }

    /** Post-cap review: a second stop does not name the token again. */
    @Test fun aSecondStopNamesNothing() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain(); l.calls.clear()
        l.lifecycle.stop("a"); l.lifecycle.stop("a"); l.drain()
        assertEquals(1, l.calls.count { it.startsWith("unregister") })
    }

    /** Post-cap review: a token offered at a start the coordinator did not take is still named at the stop. */
    @Test fun aTokenWhoseRegistrationFailedIsStillNamed() {
        val l = Lane(answer = null)
        l.lifecycle.start("a"); l.drain(); l.calls.clear()
        l.lifecycle.stop("a"); l.drain()
        assertEquals(listOf("auto false", "unregister a t1", "delete t1"), l.calls)
    }

    /** Post-cap review: an unregister that fails still deletes the token, and is not named again. */
    @Test fun aFailedUnregisterStillDeletes() {
        val l = Lane()
        l.lifecycle.start("a"); l.drain(); l.calls.clear()
        l.unregisterFails = true
        l.lifecycle.stop("a"); l.drain()
        assertEquals(listOf("auto false", "unregister a t1", "delete t1"), l.calls)
        l.calls.clear(); l.lifecycle.stop("a"); l.drain()
        assertEquals("not named again", listOf("auto false", "delete t2"), l.calls)
    }
}
