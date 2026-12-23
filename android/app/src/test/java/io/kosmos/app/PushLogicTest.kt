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
            "\u212Aosmos.kosmosplus.com",   // the Kelvin sign, which lowercases to an ASCII k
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
        assertTrue(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
        assertFalse(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = false, dismissed = false, pushConfigured = true))
        assertFalse(PushLogic.offersAsk(granted = false, asked = true, agentsCurrent = true, dismissed = false, pushConfigured = true))
        assertFalse(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = true, pushConfigured = true))
        assertFalse(PushLogic.offersAsk(granted = true, asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
    }

    /** kosmos#11787: a build without push (-PkosmosNoPush) never offers the ask; the control is the same state with push. */
    @Test fun aBuildWithoutPushNeverOffersTheAsk() {
        assertTrue("control: a build with push offers it", PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
        assertFalse(PushLogic.offersAsk(granted = false, asked = false, agentsCurrent = true, dismissed = false, pushConfigured = false))
        assertFalse("below 33 with the switch off too", PushLogic.offersAsk(PushLogic.granted(32, false, false), asked = false, agentsCurrent = true, dismissed = false, pushConfigured = false))
    }

    /** kosmos#11787: the Agents tab's ask takes the build's own answer; only the debug fixture overrides it. */
    @Test fun theAgentsTabAskUsesWhetherTheBuildHasPush() {
        val host = java.io.File("src/main/java/io/kosmos/app/agents/AgentsHost.kt").readText()
        assertTrue(host.contains("fun rememberNotifyAsk(agentsCurrent: Boolean, pushConfigured: Boolean = FirebasePush.configured()): NotifyAsk? {"))
        assertTrue(host.contains("pushConfigured = pushConfigured)) return null"))
        val calls = Regex("rememberNotifyAsk\\(agentsCurrent = [^)]*\\)[^)]*\\)").findAll(host).map { it.value }.toList()
        assertEquals("the Agents tab calls it once", 1, calls.size)
        assertFalse("and leaves the build's answer in place", calls.single().contains("pushConfigured"))
    }

    /** kosmos#10105: Android asks from API 33 (POST_NOTIFICATIONS); below it notices are on from install. */
    @Test fun notificationsNeedThePermissionOnlyFromAndroid13() {
        assertFalse(PushLogic.asksAtRunTime(32))
        assertTrue(PushLogic.asksAtRunTime(33))
        assertTrue("below 33 there is nothing to ask", PushLogic.granted(sdkInt = 32, permissionGranted = false, appSwitchOn = true))
        assertFalse(PushLogic.granted(sdkInt = 33, permissionGranted = false, appSwitchOn = true))
        assertTrue(PushLogic.granted(sdkInt = 33, permissionGranted = true, appSwitchOn = true))
        // So with the app's switch on the ask is never offered below 33, and is offered from 33 until allowed.
        assertFalse(PushLogic.offersAsk(PushLogic.granted(32, false, true), asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
        assertTrue(PushLogic.offersAsk(PushLogic.granted(36, false, true), asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
    }

    /** Raiden's review of #10129: the app's own switch off means no notices on any version, so the ask is offered. */
    @Test fun theAppsNotificationSwitchOffIsNotGranted() {
        assertFalse("below 33, switched off in settings", PushLogic.granted(sdkInt = 32, permissionGranted = false, appSwitchOn = false))
        assertFalse(PushLogic.granted(sdkInt = 24, permissionGranted = false, appSwitchOn = false))
        assertFalse("from 33, allowed but switched off", PushLogic.granted(sdkInt = 33, permissionGranted = true, appSwitchOn = false))
        assertFalse(PushLogic.granted(sdkInt = 36, permissionGranted = false, appSwitchOn = false))
        assertTrue(PushLogic.offersAsk(PushLogic.granted(32, false, false), asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
        assertTrue(PushLogic.offersAsk(PushLogic.granted(33, true, false), asked = false, agentsCurrent = true, dismissed = false, pushConfigured = true))
    }

    /** A second tap on Turn on notifications within a second of the last is dropped; the first tap never is. */
    @Test fun aQuickSecondTapIsDropped() {
        assertFalse("no tap yet", PushLogic.repeatTap(now = 5_000, last = 0))
        assertTrue("the same instant", PushLogic.repeatTap(now = 5_000, last = 5_000))
        assertTrue(PushLogic.repeatTap(now = 5_500, last = 5_000))
        assertTrue(PushLogic.repeatTap(now = 5_999, last = 5_000))
        assertFalse(PushLogic.repeatTap(now = 6_000, last = 5_000))
        assertFalse("a clock that went back is not a repeat", PushLogic.repeatTap(now = 4_000, last = 5_000))
    }

    /** Android's box only where it can grant something; otherwise Turn on notifications opens the app's settings. */
    @Test fun turnOnNotificationsAsksOnlyWhereAndroidHasABox() {
        assertEquals(PushLogic.Allow.ASK, PushLogic.allow(sdkInt = 33, permissionGranted = false))
        assertEquals(PushLogic.Allow.ASK, PushLogic.allow(sdkInt = 36, permissionGranted = false))
        assertEquals("below 33 there is no box", PushLogic.Allow.OPEN_SETTINGS, PushLogic.allow(sdkInt = 32, permissionGranted = false))
        assertEquals(PushLogic.Allow.OPEN_SETTINGS, PushLogic.allow(sdkInt = 24, permissionGranted = false))
        assertEquals("allowed, switch off: a request would change nothing", PushLogic.Allow.OPEN_SETTINGS,
            PushLogic.allow(sdkInt = 33, permissionGranted = true))
    }

    /** A tap's steps, in order: with no box only the settings open (the card stays); with a box, marked asked first. */
    @Test fun aTapOnTurnOnNotificationsMarksAskedOnlyBeforeAndroidsBox() {
        fun tap(sdk: Int, permission: Boolean, noticesOn: Boolean = false): List<String> {
            val steps = mutableListOf<String>()
            PushLogic.tapAllow(
                sdk, permission, noticesOn,
                openSettings = { steps += "settings" },
                markAsked = { steps += "asked" },
                showBox = { steps += "box" },
            )
            return steps
        }
        assertEquals("below 33: settings, card stays", listOf("settings"), tap(32, permission = false))
        assertEquals(listOf("settings"), tap(24, permission = false))
        assertEquals("allowed, switch off", listOf("settings"), tap(33, permission = true))
        assertEquals("the box: asked first, then shown", listOf("asked", "box"), tap(33, permission = false))
        assertEquals(listOf("asked", "box"), tap(36, permission = false))
        assertEquals("notices already on: nothing", emptyList<String>(), tap(32, permission = false, noticesOn = true))
        assertEquals(emptyList<String>(), tap(36, permission = true, noticesOn = true))
    }

    /** kosmos#10105: a box that settled nothing unmarks the ask before the settings open; an answer keeps it marked. */
    @Test fun aBoxThatSettledNothingKeepsTheCard() {
        fun answer(result: PushLogic.AfterAsk): List<String> {
            val steps = mutableListOf<String>()
            PushLogic.afterAnswer(result, unmarkAsked = { steps += "unmarked" }, openSettings = { steps += "settings" })
            return steps
        }
        assertEquals(listOf("unmarked", "settings"), answer(PushLogic.AfterAsk.OPEN_SETTINGS))
        assertEquals(emptyList<String>(), answer(PushLogic.AfterAsk.DONE))
    }

    /** The app's notification page exists from API 26; minSdk 24 and 25 get the app's details page. */
    @Test fun theNotificationSettingsPageNeedsAndroid8() {
        assertEquals(PushLogic.SettingsPage.APP_DETAILS, PushLogic.settingsPage(24))
        assertEquals(PushLogic.SettingsPage.APP_DETAILS, PushLogic.settingsPage(25))
        assertEquals(PushLogic.SettingsPage.APP_NOTIFICATIONS, PushLogic.settingsPage(26))
        assertEquals(PushLogic.SettingsPage.APP_NOTIFICATIONS, PushLogic.settingsPage(36))
    }

    /** kosmos#10105: an answer in Android's box ends the ask; no box at all (or none answered) opens the settings. */
    @Test fun aRequestAndroidAnsweredWithoutItsBoxOpensTheNotificationSettings() {
        assertEquals(PushLogic.AfterAsk.DONE, PushLogic.afterAsk(granted = true, rationaleBefore = false, rationaleAfter = false, noticesOn = true))
        assertEquals("first refusal in the box", PushLogic.AfterAsk.DONE,
            PushLogic.afterAsk(granted = false, rationaleBefore = false, rationaleAfter = true, noticesOn = true))
        assertEquals("second refusal in the box (Android clears the flag)", PushLogic.AfterAsk.DONE,
            PushLogic.afterAsk(granted = false, rationaleBefore = true, rationaleAfter = false, noticesOn = true))
        assertEquals("box closed unanswered after one refusal (flag stays set)", PushLogic.AfterAsk.DONE,
            PushLogic.afterAsk(granted = false, rationaleBefore = true, rationaleAfter = true, noticesOn = true))
        assertEquals("no box, or closed unanswered", PushLogic.AfterAsk.OPEN_SETTINGS,
            PushLogic.afterAsk(granted = false, rationaleBefore = false, rationaleAfter = false, noticesOn = true))
        assertEquals("allowed, but the app's switch is still off", PushLogic.AfterAsk.OPEN_SETTINGS,
            PushLogic.afterAsk(granted = true, rationaleBefore = false, rationaleAfter = false, noticesOn = false))
        assertEquals("a refusal in the box with the switch off is still an answer", PushLogic.AfterAsk.DONE,
            PushLogic.afterAsk(granted = false, rationaleBefore = false, rationaleAfter = true, noticesOn = false))
    }

    /** A tap goes through the coordinator's front door (sw.js frontDoorUrl's form), never with a credential in it. */
    @Test fun aTapOpensTheFrontDoorNotTheMacWithASession() {
        val coord = "login.kosmosplus.com"
        assertEquals(
            "https://login.kosmosplus.com/?open=studio.kosmosplus.com&agent=mona",
            PushLogic.frontDoorUrl("STUDIO.kosmosplus.com", "mona", coord),
        )
        assertEquals("https://login.kosmosplus.com/?open=studio.kosmosplus.com", PushLogic.frontDoorUrl("studio.kosmosplus.com", "a&b", coord))
        assertNull(PushLogic.frontDoorUrl("evil.example.com", "mona", coord)) // boardUrl's rule still decides
        assertNull(PushLogic.frontDoorUrl(null, "mona", coord))
        assertFalse("no fragment, no session", PushLogic.frontDoorUrl("studio.kosmosplus.com", "mona", coord)!!.contains('#'))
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

    // kosmos#8046 slice F: the chat on screen gets no notification for its own news (PushBridge.showsBanner).
    private fun n(kind: String?, session: String? = "mona", address: String? = "studio.kosmosplus.com") =
        PushLogic.Notice("t", null, address, session, "ev", kind)
    private val open = PushLogic.OpenChat("studio.kosmosplus.com", "mona")

    @Test fun theChatOnScreenGetsNoNoticeForItsOwnReplyOrNeedsYou() {
        assertFalse(PushLogic.shows(n("replied"), open))
        assertFalse(PushLogic.shows(n("needs_you"), open))
        assertFalse("the Mac's host in any case", PushLogic.shows(n("replied", address = "Studio.KosmosPlus.com"), open))
    }

    @Test fun everythingElseStillShows() {
        assertTrue("no chat on screen", PushLogic.shows(n("replied"), null))
        assertTrue("another agent", PushLogic.shows(n("replied", session = "dana"), open))
        assertTrue("the same agent on another Mac", PushLogic.shows(n("replied", address = "home.kosmosplus.com"), open))
        assertTrue("a ready", PushLogic.shows(n("ready"), open))
        assertTrue("a room post", PushLogic.shows(n("posted"), open))
        assertTrue("an older coordinator sends no kind", PushLogic.shows(n(null), open))
        assertTrue("no session", PushLogic.shows(n("replied", session = null), open))
        assertTrue("no address", PushLogic.shows(n("replied", address = null), open))
    }

    @Test fun aNoticeReadsItsKind() {
        assertEquals("needs_you", PushLogic.notice(mapOf("title" to "Mona needs you", "kind" to "needs_you"))!!.kind)
        assertNull(PushLogic.notice(mapOf("title" to "Mona needs you"))!!.kind)
    }

    @Test fun theOpenChatIsTheMacsHostAndTheSession() {
        assertEquals(open, PushLogic.openChat("https://Studio.kosmosplus.com/", "mona"))
        assertEquals(open, PushLogic.onScreen("https://studio.kosmosplus.com/", "mona", foreground = true))
        assertNull("in the background the chat is not on screen", PushLogic.onScreen("https://studio.kosmosplus.com/", "mona", false))
        assertNull(PushLogic.openChat("http://studio.kosmosplus.com/", "mona"))
        assertNull(PushLogic.openChat("not a url", "mona"))
    }

    @Test fun aClosingChatClearsOnlyItsOwn() {
        val other = PushLogic.OpenChat("studio.kosmosplus.com", "dana")
        assertNull(PushLogic.afterClose(open, open))
        assertEquals("a chat opened since keeps its own", other, PushLogic.afterClose(other, open))
        assertEquals("a chat that set nothing clears nothing", other, PushLogic.afterClose(other, null))
    }

    /** Round 8 review: the session is never sent to a coordinator that is not https. */
    @Test fun aPlainHttpCoordinatorIsSentNothing() {
        var sent = 0
        val r = PushRegistrar("http://login.example.invalid", "io.kosmos.app") { _, _, _ -> sent++; 200 }
        assertNull(r.register("sess", "a".repeat(152)))
        assertNull(r.unregister("sess", "a".repeat(152)))
        assertEquals(0, sent)
        val ok = PushRegistrar("https://login.example.invalid", "io.kosmos.app") { _, _, _ -> sent++; 200 }
        assertEquals(PushLogic.Outcome.OK, ok.register("sess", "a".repeat(152)))
        assertEquals(1, sent)
    }

    /** Iteration 6 review: a refused token or a dead session is not sent again on every recreation. */
    @Test fun onlyARetryOrNoAnswerIsSentAgainInTheSameProcess() {
        assertTrue(PushLogic.sendAgainThisProcess(null))
        assertTrue(PushLogic.sendAgainThisProcess(PushLogic.Outcome.RETRY))
        assertFalse(PushLogic.sendAgainThisProcess(PushLogic.Outcome.OK))
        assertFalse(PushLogic.sendAgainThisProcess(PushLogic.Outcome.REFUSED))
        assertFalse(PushLogic.sendAgainThisProcess(PushLogic.Outcome.SESSION_REJECTED))
    }
}
