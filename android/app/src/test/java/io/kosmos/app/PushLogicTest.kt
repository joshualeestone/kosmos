package io.kosmos.app

import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushRegistrar
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** kosmos#8046 native push: the rules ported from ios/Kosmos/PushBridgeLogic.swift, and the registration call. */
@RunWith(RobolectricTestRunner::class) // org.json is an Android stub on the plain JVM
class PushLogicTest {
    private val coord = "login.kosmosplus.com"
    private val token = "dK3x" + "a".repeat(140) + ":APA91b" + "Z_-9".repeat(10)

    @Test fun aTapOpensTheMacBoardAndTheAgentThatAsked() {
        assertEquals("https://studio.kosmosplus.com/", PushLogic.boardUrl("studio.kosmosplus.com", null, coord))
        assertEquals("https://studio.kosmosplus.com/", PushLogic.boardUrl("STUDIO.kosmosplus.com", null, coord))
        assertEquals(
            "https://studio.kosmosplus.com/?tab=detail&agent=mona-lisa_2",
            PushLogic.boardUrl("studio.kosmosplus.com", "mona-lisa_2", coord),
        )
        // A session that is not a plain agent name opens the board home, never a dead or steered tap.
        for (bad in listOf("", "Mona", "-x", "a/b", "a b", "a&tab=x", "x".repeat(65), "é")) {
            assertEquals(bad, "https://studio.kosmosplus.com/", PushLogic.boardUrl("studio.kosmosplus.com", bad, coord))
        }
    }

    @Test fun aPushCannotSteerTheWebViewAnywhereElse() {
        val refused = listOf(
            null, "", "login.kosmosplus.com", "kosmosplus.com", "evil.com", "studio.kosmosplus.com.evil.com",
            "a.b.kosmosplus.com", "studio.kosmosplus.com/x", "studio.kosmosplus.com:444", "https://studio.kosmosplus.com",
            "-studio.kosmosplus.com", "studio-.kosmosplus.com", "xn--80ak6aa92e.kosmosplus.com", "stüdio.kosmosplus.com",
            "stu dio.kosmosplus.com", "studio.kosmosplus.co", "x".repeat(64) + ".kosmosplus.com",
        )
        for (a in refused) assertNull("$a", PushLogic.boardUrl(a, "mona", coord))
        // A coordinator host with fewer than three labels refuses every tap rather than trusting a top-level domain.
        assertNull(PushLogic.boardUrl("studio.com", null, "kosmosplus.com"))
    }

    @Test fun aNoticeNeedsATitle() {
        assertNull(PushLogic.notice(mapOf("body" to "x")))
        assertNull(PushLogic.notice(mapOf("title" to "  ")))
        val n = PushLogic.notice(mapOf("title" to " Mona needs you ", "body" to "", "address" to "a", "session" to "s", "id" to "7"))!!
        assertEquals("Mona needs you", n.title)
        assertNull(n.body)
        assertEquals("7", n.id)
    }

    @Test fun tokenShape() {
        assertTrue(PushLogic.tokenOk(token))
        assertFalse(PushLogic.tokenOk("short"))
        assertFalse(PushLogic.tokenOk(token + " "))
        assertFalse(PushLogic.tokenOk(token + "\"}"))
        assertFalse(PushLogic.tokenOk(token.replaceFirst('a', 'é')))
    }

    @Test fun outcomes() {
        assertEquals(PushLogic.Outcome.OK, PushLogic.outcome(200))
        assertEquals(PushLogic.Outcome.SESSION_REJECTED, PushLogic.outcome(401))
        assertEquals(PushLogic.Outcome.REFUSED, PushLogic.outcome(403))
        for (s in listOf(null, 400, 404, 500, 503)) assertEquals("$s", PushLogic.Outcome.RETRY, PushLogic.outcome(s))
    }

    @Test fun registerSendsTheTokenWithTheSessionToTheFcmRoute() {
        val calls = mutableListOf<Triple<String, String, String>>()
        val r = PushRegistrar("https://$coord", "io.kosmos.app") { url, session, body -> calls += Triple(url, session, body); 200 }
        assertEquals(PushLogic.Outcome.OK, r.register("kst-1", token))
        assertEquals("https://login.kosmosplus.com/v1/push/fcm/register", calls[0].first)
        assertEquals("kst-1", calls[0].second)
        val body = JSONObject(calls[0].third)
        assertEquals(token, body.getString("token"))
        assertEquals("io.kosmos.app", body.getString("package"))

        assertEquals(PushLogic.Outcome.OK, r.unregister("kst-1", token))
        assertEquals("https://login.kosmosplus.com/v1/push/fcm/unregister", calls[1].first)
        assertEquals(token, JSONObject(calls[1].third).getString("token"))
    }

    @Test fun nothingIsSentWithoutASessionOrWithABadToken() {
        var sent = 0
        val r = PushRegistrar("https://$coord", "io.kosmos.app") { _, _, _ -> sent++; 200 }
        assertNull(r.register(null, token))
        assertNull(r.register("", token))
        assertNull(r.register("kst", "bad"))
        assertNull(r.unregister(null, token))
        assertEquals(0, sent)
        // Control: the same registrar does send with both present, so the zero above is not a dead transport.
        r.register("kst", token)
        assertEquals(1, sent)
    }

    @Test fun answersMapToOutcomes() {
        for ((status, want) in listOf(401 to PushLogic.Outcome.SESSION_REJECTED, 403 to PushLogic.Outcome.REFUSED, null to PushLogic.Outcome.RETRY)) {
            val r = PushRegistrar("https://$coord", "io.kosmos.app") { _, _, _ -> status }
            assertEquals(want, r.register("kst", token))
        }
    }

    /** kosmos#7222 on iOS: the ask is offered on the Agents screen with agents on it, once, never at sign-in. */
    @Test fun theNotificationAskIsOfferedOnlyWithAgentsOnScreenAndOnlyOnce() {
        assertTrue(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = false))
        assertFalse(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = false, dismissed = false))
        assertFalse(PushLogic.offersAsk(granted = false, asked = true, agentsCurrent = true, dismissed = false))
        assertFalse(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = true))
        assertFalse(PushLogic.offersAsk(granted = true, asked = false, agentsCurrent = true, dismissed = false))
    }

    /** The session rides in the fragment, as AddressChoice's hand-off does; never without a session. */
    @Test fun aTappedPageCarriesTheSessionInItsFragment() {
        assertEquals("https://studio.kosmosplus.com/#kst=KST1.a", PushLogic.withSession("https://studio.kosmosplus.com/", "KST1.a"))
        assertEquals("https://studio.kosmosplus.com/", PushLogic.withSession("https://studio.kosmosplus.com/", null))
        assertEquals("https://studio.kosmosplus.com/", PushLogic.withSession("https://studio.kosmosplus.com/", ""))
        // AddressChoice's token rule: anything else opens the page without a fragment, so nothing rides in with it.
        for (bad in listOf("a&b=c", "a#b", "a b", "a/b", "x".repeat(4097))) {
            assertEquals(bad, "https://studio.kosmosplus.com/", PushLogic.withSession("https://studio.kosmosplus.com/", bad))
        }
    }

    /** A long title or body is cut, never through the middle of an emoji. */
    @Test fun aLongNoticeIsCutWholeCharactersOnly() {
        val emoji = "\uD83D\uDE00" // one emoji, two UTF-16 units
        val title = "a".repeat(199) + emoji
        val n = PushLogic.notice(mapOf("title" to title))!!
        assertEquals("a".repeat(199), n.title) // the emoji did not fit whole, so it is dropped, not halved
        assertEquals("a".repeat(198) + emoji, PushLogic.notice(mapOf("title" to "a".repeat(198) + emoji + "b"))!!.title)
        assertEquals(1000, PushLogic.notice(mapOf("title" to "t", "body" to "b".repeat(1500)))!!.body!!.length)
    }
}
