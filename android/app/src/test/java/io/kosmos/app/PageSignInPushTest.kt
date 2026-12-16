package io.kosmos.app

import io.kosmos.app.push.PushLifecycle
import io.kosmos.app.push.PushLogic
import io.kosmos.app.shell.PageBridge
import io.kosmos.app.signin.AppSession
import io.kosmos.app.signin.InMemorySessionStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#11224: a sign-in on a Kosmos+ page inside the app registers the phone for push, and a sign-out there
 * unregisters it. The app's own bridge, session and push lane run here; Firebase and Kosmos+ are behind [fcm].
 * The app's own wiring is repeated here rather than run, and its source text is pinned: the lines that start and stop
 * push in the last two tests, the one that takes the page's message in SessionScriptsWiringTest. Robolectric for
 * android.util.Log.
 */
@RunWith(RobolectricTestRunner::class)
class PageSignInPushTest {
    private val origin = "https://login.kosmosplus.com"
    private val calls = mutableListOf<String>()
    private val fcm = object : PushLifecycle.Fcm {
        override fun setAutoInit(on: Boolean) { }
        override fun token() = "fcm1"
        override fun deleteToken() { calls += "delete" }
        override fun register(session: String, token: String): PushLogic.Outcome? { calls += "register $session $token"; return PushLogic.Outcome.OK }
        override fun unregister(session: String?, token: String) { calls += "unregister $session $token" }
    }
    private val push = PushLifecycle({ it.run() }, fcm)
    private val app = AppSession(InMemorySessionStore(), stopPush = { push.stop(it) }, clearKept = { }, log = { })
    private var held: String? = null

    /** What the page posts, as the bridge's script sends it, then what BoardApp does with the session that results. */
    private fun page(data: String, from: String = origin) {
        PageBridge.handle(data, from, isMainFrame = true, coordinatorOrigin = origin, onMessage = { m ->
            val next = app.take(m, held)
            if (next != held) { held = next; next?.let { push.start(it) } }
        }, log = { })
    }

    @After fun forgetNothing() = AppSession.resetForTest()

    @Test fun aSignInOnThePageRegistersThePhoneOnce() {
        page("in:kst_a")
        page("in:kst_a")   // the page says it again each time it draws its signed-in home
        assertEquals(listOf("register kst_a fcm1"), calls)
    }

    @Test fun aFreshSessionFromThePageRegistersAgain() {
        held = "kst_a"; push.start("kst_a")   // a launch with a saved session
        page("in:kst_b")   // another account, or the fresh session a new second step hands back
        assertEquals(listOf("register kst_a fcm1", "register kst_b fcm1"), calls)
    }

    @Test fun aSignOutOnThePageUnregistersThePhone() {
        page("in:kst_a")
        page("out")
        assertEquals(listOf("register kst_a fcm1", "unregister kst_a fcm1", "delete"), calls)
    }

    @Test fun anotherSiteRegistersNothing() {
        page("in:kst_a", from = "https://example.com")
        assertTrue(calls.isEmpty())
    }

    @Test fun theBoardStartsPushForEachSessionItHolds() {
        val src = java.io.File("src/main/java/io/kosmos/app/MainActivity.kt").readText()
        assertTrue(src.contains("LaunchedEffect(token) { token?.let { FirebasePush.start(context, it) } }"))
    }

    @Test fun theAppsSessionStopsPushAtASignOut() {
        val src = java.io.File("src/main/java/io/kosmos/app/signin/AppSession.kt").readText()
        assertTrue(src.contains("stopPush = { FirebasePush.stop(ctx, it) }"))
    }
}
