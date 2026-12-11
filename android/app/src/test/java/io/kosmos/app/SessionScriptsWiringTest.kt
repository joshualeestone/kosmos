package io.kosmos.app

import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#10662 (iteration 3 review): a session change while the board WebView lives re-arms its start scripts with the
 * new session and the forgotten ones, so a page signing in as another account is never handed the old session back.
 */
class SessionScriptsWiringTest {
    private val src = java.io.File("src/main/java/io/kosmos/app/MainActivity.kt").readText()

    @Test fun theStartScriptsFollowTheSession() {
        assertTrue("kept from the factory", src.contains("sessionScripts = BoardSessionScripts(this, coordinatorOrigin)"))
        assertTrue("re-armed on each session change",
            src.contains("LaunchedEffect(session, sessionScripts) { sessionScripts?.apply(session, io.kosmos.app.signin.AppSession.forgotten) }"))
    }

    @Test fun thePagesSessionMessagesReachTheApp() {
        assertTrue(src.contains("PageBridge.install(this, coordinatorOrigin, onMessage = { pageSession(it) })"))
        assertTrue(src.contains("onPageSession = { m -> val next = appSession.take(m, token); if (next != token) token = next }"))
    }
}
