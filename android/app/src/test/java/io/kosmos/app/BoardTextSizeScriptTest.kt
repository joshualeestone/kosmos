package io.kosmos.app

import android.webkit.WebView
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.BoardTextSizeScript
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/**
 * kosmos#8046 text size, review 4: the WebView's zoom follows the page's origin as pages load and as the step
 * changes, and putting the same factor on twice does nothing.
 */
@RunWith(RobolectricTestRunner::class)
class BoardTextSizeScriptTest {
    private val origin = "https://login.kosmosplus.com"
    private val web = WebView(ApplicationProvider.getApplicationContext())
    private var progress = 100
    private val script = BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress })

    @Test fun eachPageStartGetsItsOriginsZoom() {
        script.started("https://login.kosmosplus.com/?tab=settings", 1.375)
        assertEquals("the board's origin: the style carries the factor", 100, web.settings.textZoom)
        script.started("http://192.168.1.20:7777/", 1.375)
        assertEquals("a Mac-hosted page: the zoom carries it", 138, web.settings.textZoom)
    }

    @Test fun aStepOnAMacHostedPageChangesItsZoomAndTheSameStepTwiceDoesNothing() {
        web.loadUrl("http://192.168.1.20:7777/")
        script.apply(1.25)
        assertEquals(125, web.settings.textZoom)
        web.settings.textZoom = 77                        // a marker: a repeat apply must not touch it
        script.apply(1.25)
        assertEquals("the same factor again is not re-applied", 77, web.settings.textZoom)
        script.apply(0.875)
        assertEquals(88, web.settings.textZoom)
    }

    @Test fun aStepOnTheBoardKeepsItsZoomAt100() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.apply(1.375)
        assertEquals(100, web.settings.textZoom)
        assertEquals("the board page's style was put on", true,
            shadowOf(web).lastEvaluatedJavascript?.contains("calc(100% * 1.375)") == true)
    }

    @Test fun aPxBoardPageGetsTheFactorAsItsZoomAndLosesTheStyle() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        script.probeAnswered("false", script.currentLoad)
        assertEquals("an older Mac's px board: the zoom carries it", 125, web.settings.textZoom)
        assertEquals("and the style comes off", true, shadowOf(web).lastEvaluatedJavascript?.contains("kapp-textsize") == true &&
            shadowOf(web).lastEvaluatedJavascript?.contains(".remove()") == true)
        script.probeAnswered("true", script.currentLoad)
        assertEquals("a rem page is set back to 100, not left at an earlier answer's zoom", 100, web.settings.textZoom)
        assertEquals("and its style is put back on", true,
            shadowOf(web).lastEvaluatedJavascript?.contains("calc(100% * 1.25)") == true)
    }

    @Test fun anAnswerForAnEarlierLoadIsDropped() {
        web.loadUrl("https://login.kosmosplus.com/a")
        script.started(web.url, 1.25)
        script.apply(1.25)
        val first = script.currentLoad
        web.loadUrl("https://login.kosmosplus.com/b")
        script.started(web.url, 1.25)
        script.probeAnswered("false", first)
        assertEquals("page a's late answer does not touch page b", 100, web.settings.textZoom)
    }

    @Test fun anAnswerUsesTheNewestStepNotTheOneAtLoad() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.0)
        script.apply(1.0)
        val asked = script.currentLoad
        script.apply(1.375)                               // a step while the probe is out
        script.probeAnswered("false", asked)
        assertEquals("the newest factor, not the one at load", 138, web.settings.textZoom)
    }

    /** Review 11: afterLoad end to end, answered through the WebView's own callback. */
    @Test fun afterLoadAsksAndAPxAnswerSetsTheZoom() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        script.afterLoad(1.25)
        assertEquals("the probe was asked", true, shadowOf(web).lastEvaluatedJavascript?.contains("s-sec-text") == true)
        shadowOf(web).lastEvaluatedJavascriptCallback.onReceiveValue("false")
        assertEquals(125, web.settings.textZoom)
    }

    @Test fun anAnswerArrivingAfterTheNextLoadStartedIsDropped() {
        web.loadUrl("https://login.kosmosplus.com/a")
        script.started(web.url, 1.25)
        script.apply(1.25)
        script.afterLoad(1.25)
        val answer = shadowOf(web).lastEvaluatedJavascriptCallback
        web.loadUrl("https://login.kosmosplus.com/b")
        script.started(web.url, 1.25)
        answer.onReceiveValue("false")
        assertEquals("page a's answer does not move page b's zoom", 100, web.settings.textZoom)
    }

    @Test fun noProbeWhileALoadIsInProgressOrOffTheBoard() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        val before = shadowOf(web).lastEvaluatedJavascript
        progress = 40
        script.afterLoad(1.25)
        assertEquals("a finish during the next load is not probed", before, shadowOf(web).lastEvaluatedJavascript)
        progress = 100
        web.loadUrl("http://192.168.1.20:7777/")
        script.started(web.url, 1.25)
        script.afterLoad(1.25)
        assertEquals("a page off the board's origin is not probed", before, shadowOf(web).lastEvaluatedJavascript)
    }

    /** Raiden's review of #10041: the board a signed-in person sees is on their Mac's host, so it is a board page. */
    @Test fun aBoardOnAMacHostGetsTheStyleAndIsProbed() {
        web.loadUrl("https://leo.kosmosplus.com/?tab=settings")
        script.started(web.url, 1.375)
        assertEquals("the Mac's rem board: the style carries the factor", 100, web.settings.textZoom)
        script.apply(1.375)
        assertEquals("a step puts the style on the page shown now", true,
            shadowOf(web).lastEvaluatedJavascript?.contains("calc(100% * 1.375)") == true)
        script.afterLoad(1.375)
        assertEquals("the probe was asked", true, shadowOf(web).lastEvaluatedJavascript?.contains("s-sec-text") == true)
        shadowOf(web).lastEvaluatedJavascriptCallback.onReceiveValue("false")
        assertEquals("an older Mac's px board: the zoom carries it", 138, web.settings.textZoom)
    }

    @Test fun aHostTheRuleReachesThatIsNotAMacLosesTheStyle() {
        web.loadUrl("https://a.leo.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        assertEquals("not a board page: the zoom carries it", 125, web.settings.textZoom)
        script.afterLoad(1.25)
        assertEquals("the document-start style comes off", true, shadowOf(web).lastEvaluatedJavascript?.contains(".remove()") == true)
    }

    /** Liu Kang's review of #10041, item 2: a finish that arrives before progress is 100 skips the check; it runs
     *  when this load's progress reaches 100, not at the next load. */
    @Test fun aCheckSkippedUnder100RunsWhenThisLoadReaches100() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        val before = shadowOf(web).lastEvaluatedJavascript
        progress = 80
        script.afterLoad(1.25)
        assertEquals("skipped", before, shadowOf(web).lastEvaluatedJavascript)
        assertEquals(true, script.checkWaiting)
        script.progressed(90, 1.25)
        assertEquals("not yet", before, shadowOf(web).lastEvaluatedJavascript)
        // The getter still reads 80 (it may lag the callback): the 100 the callback gave is what counts.
        script.progressed(100, 1.25)
        assertEquals("the probe is asked at 100", true, shadowOf(web).lastEvaluatedJavascript?.contains("s-sec-text") == true)
        assertEquals(false, script.checkWaiting)
        shadowOf(web).lastEvaluatedJavascriptCallback.onReceiveValue("false")
        assertEquals("a px page gets the factor without waiting for another load", 125, web.settings.textZoom)
    }

    @Test fun aSkippedCheckIsDroppedWhenTheNextLoadStarts() {
        web.loadUrl("https://login.kosmosplus.com/a")
        script.started(web.url, 1.25)
        script.apply(1.25)
        progress = 80
        script.afterLoad(1.25)
        web.loadUrl("https://login.kosmosplus.com/b")
        script.started(web.url, 1.25)
        assertEquals("the next load clears it", false, script.checkWaiting)
        val before = shadowOf(web).lastEvaluatedJavascript
        progress = 100
        script.progressed(100, 1.25)
        assertEquals("no probe for the older load at the next load's 100", before, shadowOf(web).lastEvaluatedJavascript)
    }

    @Test fun theChromeClientPassesProgressOn() {
        var seen = -1
        io.kosmos.app.shell.BoardChromeClient { seen = it }.onProgressChanged(web, 100)
        assertEquals(100, seen)
    }

    /** Liu Kang's review of #10041, item 1: a page that answered px starts its next load at the factor, saved on the
     *  phone, so its text does not jump when the check answers; a rem answer forgets it. */
    @Test fun aPageThatAnsweredPxStartsItsNextLoadAtTheFactor() {
        var saved: List<String> = emptyList()
        val first = BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress }, savePx = { saved = it })
        web.loadUrl("https://login.kosmosplus.com/signin?x=1")
        first.started(web.url, 1.25)
        first.apply(1.25)
        assertEquals("not known yet: a rem page", 100, web.settings.textZoom)
        first.probeAnswered("false", first.currentLoad)
        assertEquals(listOf("https://login.kosmosplus.com/signin"), saved)

        val later = BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress }, rememberedPx = saved, savePx = { saved = it })
        later.apply(1.25)
        later.started("https://login.kosmosplus.com/signin?x=2", 1.25)
        assertEquals("remembered px: the zoom carries the factor from the start", 125, web.settings.textZoom)
        later.started("https://login.kosmosplus.com/", 1.25)
        assertEquals("another page on the origin is not", 100, web.settings.textZoom)

        web.loadUrl("https://login.kosmosplus.com/signin")
        later.started(web.url, 1.25)
        later.probeAnswered("true", later.currentLoad)
        assertEquals("it answered rem (updated): forgotten", emptyList<String>(), saved)
        assertEquals(100, web.settings.textZoom)
    }

    /** Liu Kang's review of #10041 (nit): a step removes the document-start script it added and adds the new one, so
     *  only one is ever armed; the same factor again touches neither; no relay domain origin set, no script. */
    @Test fun aStepReplacesTheDocumentStartScript() {
        val added = mutableListOf<Pair<String, Set<String>>>()
        val removed = mutableListOf<Int>()
        val s = BoardTextSizeScript(web, origin, documentStart = { true }, progress = { progress },
            addStart = { js, origins -> added.add(js to origins); val n = added.size; androidx.webkit.ScriptHandler { removed.add(n) } })
        s.apply(1.25)
        assertEquals(1, added.size)
        assertEquals(setOf("https://login.kosmosplus.com", "https://*.kosmosplus.com"), added[0].second)
        assertEquals(true, added[0].first.contains("calc(100% * 1.25)"))
        assertEquals(emptyList<Int>(), removed)
        s.apply(1.25)
        assertEquals("the same factor again adds nothing", 1, added.size)
        s.apply(1.375)
        assertEquals("the first is removed", listOf(1), removed)
        assertEquals(2, added.size)
        assertEquals(true, added[1].first.contains("calc(100% * 1.375)"))
        val off = mutableListOf<String>()
        BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress },
            addStart = { js, _ -> off.add(js); androidx.webkit.ScriptHandler { } }).apply(1.25)
        assertEquals("a WebView without the feature adds none", emptyList<String>(), off)
    }

    /** Review of the follow-up: only a clear answer is remembered, so a failed probe on a rem board does not save it
     *  as px (its next load would start at the factor under the board's own style). */
    @Test fun aFailedProbeIsNotRemembered() {
        var saved: List<String>? = null
        val s = BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress }, savePx = { saved = it })
        web.loadUrl("https://leo.kosmosplus.com/")
        s.started(web.url, 1.25)
        s.apply(1.25)
        s.probeAnswered(null, s.currentLoad)
        assertEquals("this load is treated as px", 125, web.settings.textZoom)
        s.probeAnswered("null", s.currentLoad)
        assertEquals("but nothing is saved", null, saved)
        s.probeAnswered("false", s.currentLoad)
        assertEquals("CONTROL: a clear px answer is saved", listOf("https://leo.kosmosplus.com/"), saved)
    }

    /** Liu Kang's review of #10041 at 4f52ef77d4: an error page at a computer's address (the relay's offline page, a
     *  502) has no Text Size section and answers a clear false; it must not mark that address px. WebView can report a
     *  main frame's HTTP error before or after the load starts, so both orders are vetoed. */
    @Test fun anErrorPageIsNotRememberedAsPx() {
        var saved: List<String>? = null
        val s = BoardTextSizeScript(web, origin, documentStart = { false }, progress = { progress }, savePx = { saved = it })
        s.apply(1.25)
        web.loadUrl("https://leo.kosmosplus.com/")
        s.started(web.url, 1.25)
        s.mainFrameNotOk("https://leo.kosmosplus.com/")            // after the start
        s.probeAnswered("false", s.currentLoad)
        assertEquals("the error page gets the factor as its zoom for this load", 125, web.settings.textZoom)
        assertEquals("but is not remembered", null, saved)

        s.mainFrameNotOk("https://leo.kosmosplus.com/?retry=1")    // before the next start, same page key
        s.started("https://leo.kosmosplus.com/", 1.25)
        s.probeAnswered("false", s.currentLoad)
        assertEquals("an error reported before its start is matched too", null, saved)

        s.mainFrameNotOk("https://other.kosmosplus.com/")          // another page's error does not carry over
        s.started("https://leo.kosmosplus.com/", 1.25)
        s.probeAnswered("false", s.currentLoad)
        assertEquals("CONTROL: a clean load of a px page is remembered", listOf("https://leo.kosmosplus.com/"), saved)
    }

    /** The other order of item 2: progress reaches 100 before the finish, so nothing waits and the finish probes. */
    @Test fun progressAt100BeforeTheFinishLeavesTheFinishToProbe() {
        web.loadUrl("https://login.kosmosplus.com/")
        script.started(web.url, 1.25)
        script.apply(1.25)
        val before = shadowOf(web).lastEvaluatedJavascript
        script.progressed(100, 1.25)
        assertEquals("nothing was waiting: no probe yet", before, shadowOf(web).lastEvaluatedJavascript)
        script.afterLoad(1.25)
        assertEquals("the finish asks", true, shadowOf(web).lastEvaluatedJavascript?.contains("s-sec-text") == true)
        assertEquals(false, script.checkWaiting)
    }

    @Test fun theClientReportsAMainFrameHttpErrorOnly() {
        val seen = mutableListOf<String>()
        val client = io.kosmos.app.shell.BoardWebViewClient(ApplicationProvider.getApplicationContext(), origin, { true }, { _, _ -> },
            onMainFrameNotOk = { seen.add(it) })
        fun req(url: String, main: Boolean) = object : android.webkit.WebResourceRequest {
            override fun getUrl() = android.net.Uri.parse(url)
            override fun isForMainFrame() = main
            override fun isRedirect() = false
            override fun hasGesture() = false
            override fun getMethod() = "GET"
            override fun getRequestHeaders() = emptyMap<String, String>()
        }
        val bad = android.webkit.WebResourceResponse("text/html", "utf-8", 502, "Bad Gateway", emptyMap(), null)
        client.onReceivedHttpError(web, req("https://leo.kosmosplus.com/", true), bad)
        client.onReceivedHttpError(web, req("https://leo.kosmosplus.com/a.png", false), bad)
        assertEquals(listOf("https://leo.kosmosplus.com/"), seen)
    }
}
