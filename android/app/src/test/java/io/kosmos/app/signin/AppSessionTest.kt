package io.kosmos.app.signin

import io.kosmos.app.shell.BoardScripts
import io.kosmos.app.shell.PageBridge
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#10662 (signout-8046): a Kosmos+ page's sign-out ends the app's session (the store cleared, push stopped, the
 * account's things gone, the session forgotten), and nothing writes the token back afterwards.
 */
class AppSessionTest {
    private val store = InMemorySessionStore("kst_old")
    private val steps = mutableListOf<String>()
    private val session = AppSession(
        store,
        stopPush = { steps.add("push stopped for $it") },
        clearKept = { steps.add("kept cleared") },
        log = { },
    )

    @After fun forgetNothing() = AppSession.resetForTest()

    @Test fun aSignOutClearsTheStoreStopsPushAndForgetsTheSession() {
        assertNull(session.take(PageBridge.Message.SignedOut, "kst_old"))
        assertNull("the store is cleared", store.load())
        assertEquals("push first, while the session can still name the token", listOf("push stopped for kst_old", "kept cleared"), steps)
        assertEquals(listOf("kst_old"), AppSession.forgotten)
    }

    @Test fun aSignOutWithNothingHeldDoesNothing() {
        val empty = InMemorySessionStore(null)
        val s = AppSession(empty, { steps.add("push") }, { steps.add("cleared") }, { })
        assertNull(s.take(PageBridge.Message.SignedOut, null))
        assertTrue(steps.isEmpty())
        assertTrue(AppSession.forgotten.isEmpty())
    }

    @Test fun nothingWritesTheTokenBackAfterASignOut() {
        session.take(PageBridge.Message.SignedOut, "kst_old")
        // The page's restore() handing the old session back is refused, and the store stays empty.
        assertNull(session.take(PageBridge.Message.SignedIn("kst_old"), null))
        assertNull(store.load())
        // The next board page's start script carries no session and removes a kept copy of the old one.
        val scripts = BoardScripts.startScripts(null, AppSession.forgotten, "https://login.kosmosplus.com")
        val forget = scripts.single { it.contains("kst_old") }
        assertTrue("no session is set", forget.contains("var a = [null,"))
        assertTrue("the old one is in the forget list", forget.contains("[\"kst_old\"]"))
    }

    @Test fun aSignInFromThePageAsAnotherAccountIsKeptAndTheSameOneChangesNothing() {
        assertEquals("kst_new", session.take(PageBridge.Message.SignedIn("kst_new"), "kst_old"))
        assertEquals("kst_new", store.load())
        assertEquals(listOf("kept cleared"), steps)
        steps.clear()
        assertEquals("kst_new", session.take(PageBridge.Message.SignedIn("kst_new"), "kst_new"))
        assertTrue("the same session again: nothing", steps.isEmpty())
    }

    @Test fun signOutThenANewAccountWorks() {
        session.take(PageBridge.Message.SignedOut, "kst_old")
        assertEquals("kst_other", session.take(PageBridge.Message.SignedIn("kst_other"), null))
        assertEquals("kst_other", store.load())
    }
}
