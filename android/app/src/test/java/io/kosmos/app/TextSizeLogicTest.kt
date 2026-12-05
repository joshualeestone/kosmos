package io.kosmos.app

import io.kosmos.app.shell.appDensity
import io.kosmos.app.shell.boardSpOf
import androidx.compose.ui.unit.Density
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.shell.TextSizeLogic
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import java.util.Locale

/**
 * kosmos#8046 text size (the Android half of #9832): the five steps, the factor both native text and board pages
 * draw at, the 2.0 cap, which buttons are on, the reset, and the style board pages get. Pure JVM.
 */
class TextSizeLogicTest {

    private fun near(want: Double, got: Double, what: String) = assertEquals(what, want, got, 1e-9)

    @Test fun theStepsAreTheBoardsAndExactAtThePhonesDefault() {
        val want = listOf(0.875, 1.0, 1.125, 1.25, 1.375)
        for (i in 0..4) near(want[i], TextSizeLogic.factor(1f, i), "step $i at a phone scale of 1")
        assertEquals(listOf("87.5%", "100% (default)", "112.5%", "125%", "137.5%"), TextSizeLogic.labels)
        assertEquals("100% is the default", 1, TextSizeLogic.defaultStep)
        assertEquals("the iPhone's key and meaning", "kosmos.textSizeStep", TextSizeLogic.storeKey)
    }

    @Test fun itStartsFromThePhonesOwnScale() {
        near(1.3f.toDouble(), TextSizeLogic.factor(1.3f, 1), "100% is what the phone gives")
        near(1.3f.toDouble() * 1.125, TextSizeLogic.factor(1.3f, 2), "112.5% of the phone's own")
        near(0.85f.toDouble() * 0.875, TextSizeLogic.factor(0.85f, 0), "smaller is never capped")
    }

    @Test fun aStoredOrUnreadableValueFallsBackSafely() {
        assertEquals(1, TextSizeLogic.step(null))
        assertEquals(1, TextSizeLogic.step(-1))
        assertEquals(1, TextSizeLogic.step(5))
        assertEquals(4, TextSizeLogic.step(4))
        near(1.0, TextSizeLogic.factor(Float.NaN, 1), "an unreadable phone scale is 1")
        near(1.0, TextSizeLogic.factor(0f, 1), "a zero phone scale is 1")
        near(1.0, TextSizeLogic.factor(1f, 9), "a step out of range is the default")
    }

    @Test fun theTotalIsCappedAtTwoButNeverBelowThePhonesOwn() {
        near(2.0, TextSizeLogic.factor(1.6f, 4), "1.6 x 1.375 = 2.2 is held at 2.0")
        near(2.0, TextSizeLogic.factor(1.6f, 3), "1.6 x 1.25 = 2.0")
        near(2.2, TextSizeLogic.factor(2.2f, 4).let { Math.round(it * 1e6) / 1e6 }, "a phone above the cap keeps its own")
        near(2.2 * 0.875, TextSizeLogic.factor(2.2f, 0).let { Math.round(it * 1e6) / 1e6 }, "and can still go smaller")
    }

    @Test fun aButtonIsOffOnlyWhenNoStepThatWayChangesTheSize() {
        assertNull("at the smallest", TextSizeLogic.smallerStep(1f, 0))
        assertNull("at the largest", TextSizeLogic.largerStep(1f, 4))
        assertEquals(2, TextSizeLogic.largerStep(1f, 1))
        assertEquals(0, TextSizeLogic.smallerStep(1f, 1))
        // At a phone scale of 1.6, steps 3 and 4 both draw 2.0: the plus is off at 3 (a dead tap), and from 4 the minus
        // skips 3 to reach a size that differs.
        assertNull("step 4 draws what step 3 draws", TextSizeLogic.largerStep(1.6f, 3))
        assertEquals("the minus skips the equal step", 2, TextSizeLogic.smallerStep(1.6f, 4))
        // A phone above the cap: every larger step draws the phone's own, so the plus is off from 100%.
        assertNull(TextSizeLogic.largerStep(2.2f, 1))
        assertEquals(0, TextSizeLogic.smallerStep(2.2f, 1))
    }

    @Test fun theCapNoteShowsWhenTheCapNotTheEndKeepsThePlusOff() {
        assertFalse("the plus is on", TextSizeLogic.showsCapNote(1f, 2))
        assertFalse("the last position, not the cap", TextSizeLogic.showsCapNote(1f, 4))
        assertTrue("the cap", TextSizeLogic.showsCapNote(1.6f, 3))
        assertTrue("a phone already above the cap", TextSizeLogic.showsCapNote(2.2f, 4))
        assertTrue("the last position, capped (1.5 x 1.375 = 2.06 draws 2.0, shown as 133%)", TextSizeLogic.showsCapNote(1.5f, 4))
        assertEquals("133%", TextSizeLogic.shown(1.5f, 4))
        assertTrue(TextSizeLogic.showsCapNote(2.2f, 0))
    }

    @Test fun resetShowsAwayFromTheDefaultAndTalkBackSaysTheValue() {
        assertFalse(TextSizeLogic.showsReset(1))
        for (s in listOf(0, 2, 3, 4)) assertTrue("step $s", TextSizeLogic.showsReset(s))
        assertEquals("Text size, 112.5 percent", TextSizeLogic.spokenShown(1f, 2))
        assertEquals("Text size, 100 percent (default)", TextSizeLogic.spokenShown(1f, 1))
    }

    @Test fun theCssNumberIsAPlainDecimalInAnyLocale() {
        val was = Locale.getDefault()
        try {
            Locale.setDefault(Locale.GERMANY)
            assertEquals("1.125", TextSizeLogic.cssNumber(1.125))
            assertEquals("1", TextSizeLogic.cssNumber(1.0))
            assertEquals("2", TextSizeLogic.cssNumber(2.0))
            assertEquals("0.875", TextSizeLogic.cssNumber(0.875))
        } finally {
            Locale.setDefault(was)
        }
    }

    @Test fun boardPagesGetTheFactorAsTheRootSizeAndLoseTheBoardsOwnControl() {
        val css = TextSizeLogic.pageCss(1.25)
        assertTrue(css, css.contains("html { font-size: calc(100% * 1.25) !important; }"))
        assertFalse("the Mac's --text-scale does not multiply in", css.contains("--text-scale"))
        assertTrue("its Settings button is hidden", css.contains("#s-nav [data-go=\"text\"] { display: none !important; }"))
        assertTrue("and the profile menu's copy, in a rule of its own", css.contains("#pnav-settings li:has(> [data-pnav-sec=\"text\"]) { display: none !important; }"))
        val rules = css.split("}").map { it.substringBefore("{") }
        assertFalse("no rule mixes :has() with the button's selector (a WebView without :has drops the whole rule)",
            rules.any { it.contains(":has(") && it.contains("#s-nav") })
        assertFalse("the section itself is left, so ?sec=text is not an empty page", css.contains("#s-sec-text"))
        val js = TextSizeLogic.pageScript(1.25)
        assertTrue("one style element, replaced on each step", js.contains("getElementById('kapp-textsize')"))
        assertTrue(js.contains("s.textContent = 'html { font-size: calc(100% * 1.25) !important; }"))
    }

    @Test fun onlyTheBoardsOriginIsReachedOnAStep() {
        val o = "https://login.kosmosplus.com"
        assertTrue(TextSizeLogic.appliesTo("https://login.kosmosplus.com/?tab=settings", o))
        assertTrue(TextSizeLogic.appliesTo("https://LOGIN.kosmosplus.com:443/x", o))
        assertFalse(TextSizeLogic.appliesTo("https://evil.example/", o))
        assertFalse(TextSizeLogic.appliesTo("http://login.kosmosplus.com/", o))
        assertFalse(TextSizeLogic.appliesTo(null, o))
        assertFalse(TextSizeLogic.appliesTo("https://login.kosmosplus.com/", "not a url"))
    }

    /** Raiden's review of #10041: the coordinator's sign-in opens the board at https://<mac>.<relay domain>/ (relay
     *  signin.html addressUrl), so a Mac host is a board page, by the shell's own rule (ShellLoad.isMacHost). */
    @Test fun aMacHostIsABoardPage() {
        val o = "https://login.kosmosplus.com"
        assertTrue(TextSizeLogic.appliesTo("https://leo.kosmosplus.com/?tab=settings", o))
        assertTrue(TextSizeLogic.appliesTo("https://LEO.kosmosplus.com:443/", o))
        assertFalse("another port", TextSizeLogic.appliesTo("https://leo.kosmosplus.com:8443/", o))
        assertFalse("plain http", TextSizeLogic.appliesTo("http://leo.kosmosplus.com/", o))
        assertFalse("two labels under the relay domain", TextSizeLogic.appliesTo("https://a.leo.kosmosplus.com/", o))
        assertFalse("a lookalike domain", TextSizeLogic.appliesTo("https://leo.kosmosplus.com.evil.example/", o))
        assertFalse("a punycode label", TextSizeLogic.appliesTo("https://xn--leo-abc.kosmosplus.com/", o))
        assertEquals("a rem board on a Mac: the style carries it", 100, TextSizeLogic.zoomFor("https://leo.kosmosplus.com/", o, 1.375))
        assertEquals("an older Mac's px board", 138, TextSizeLogic.zoomFor("https://leo.kosmosplus.com/", o, 1.375, remPage = false))
        // Agrees with the shell's rule on every host it accepts or refuses here.
        for (h in listOf("leo.kosmosplus.com", "a.leo.kosmosplus.com", "login.kosmosplus.com", "kosmosplus.com", "-x.kosmosplus.com", "evil.example")) {
            val board = TextSizeLogic.appliesTo("https://$h/", o)
            assertEquals(h, h == "login.kosmosplus.com" || ShellLoad.isMacHost(h, "login.kosmosplus.com"), board)
        }
    }

    @Test fun theDocumentStartRuleCoversEveryMacAndTheRestIsTakenOff() {
        val o = "https://login.kosmosplus.com"
        assertEquals(setOf("https://login.kosmosplus.com", "https://*.kosmosplus.com"), TextSizeLogic.scriptOrigins(o))
        assertEquals("no relay domain: the origin alone", setOf("https://localhost:8443"), TextSizeLogic.scriptOrigins("https://localhost:8443"))
        assertEquals(emptySet<String>(), TextSizeLogic.scriptOrigins("not a url"))
        assertTrue("a Mac", TextSizeLogic.inScriptRule("https://leo.kosmosplus.com/", o))
        assertTrue("several labels: the rule reaches it", TextSizeLogic.inScriptRule("https://a.leo.kosmosplus.com/x", o))
        assertFalse("but it is not a board page, so the shell takes the style off", TextSizeLogic.appliesTo("https://a.leo.kosmosplus.com/x", o))
        assertFalse(TextSizeLogic.inScriptRule("https://leo.kosmosplus.com:8443/", o))
        assertFalse(TextSizeLogic.inScriptRule("https://evil.example/", o))
        assertFalse(TextSizeLogic.inScriptRule("https://kosmosplus.com.evil.example/", o))
        // Every board page is inside the rule, so no board page ever lacks the document-start style.
        for (u in listOf("https://login.kosmosplus.com/", "https://leo.kosmosplus.com/", "https://a-b-9.kosmosplus.com/x"))
            assertTrue(u, TextSizeLogic.appliesTo(u, o) && TextSizeLogic.inScriptRule(u, o))
    }

    /** Review of the Mac-host fix: the board-page test and the script's rule read the relay domain one way. */
    @Test fun aCoordinatorWithNoRelayDomainHasNoMacPages() {
        for (c in listOf("http://login.kosmosplus.com", "https://login.kosmosplus.com:8443", "https://kosmosplus.com")) {
            assertFalse(c, TextSizeLogic.appliesTo("https://leo.kosmosplus.com/", c))
            assertFalse(c, TextSizeLogic.inScriptRule("https://leo.kosmosplus.com/", c))
            assertEquals(c, 1, TextSizeLogic.scriptOrigins(c).size)
            assertTrue("its own origin still is", TextSizeLogic.appliesTo(c + "/x", c))
        }
        assertTrue("one valid label is a board page by the shell's rule; the probe decides its zoom",
            TextSizeLogic.appliesTo("https://community.kosmosplus.com/", "https://login.kosmosplus.com"))
        assertFalse("the bare domain is outside the script's rule", TextSizeLogic.inScriptRule("https://kosmosplus.com/", "https://login.kosmosplus.com"))
    }

    @Test fun theScriptChecksWhereItRunsBeforePuttingTheStyleOn() {
        val js = TextSizeLogic.pageScript(1.25, "https://login.kosmosplus.com")
        assertTrue("the top document only", js.contains("if (window !== window.top) return;"))
        assertTrue("the coordinator's origin", js.contains("location.origin === 'https://login.kosmosplus.com'"))
        assertTrue("one label under the relay domain", js.contains("/^[a-z0-9-]{1,63}$/.test(h.slice(0, -15))") && js.contains("h.slice(-15) === '.kosmosplus.com'"))
        assertTrue("the check comes before the style is put on", js.indexOf("window.top") < js.indexOf("function put()"))
        assertEquals("no coordinator: no check (a step on a page already known to be a board page)", false,
            TextSizeLogic.pageScript(1.25).contains("window.top"))
        assertTrue("an unreadable coordinator: the script does nothing",
            TextSizeLogic.pageScript(1.25, "not a url").lines().any { it.trim() == "return;" })
    }

    /** Liu Kang's review of #10041, item 1: the start script takes its own style off a page with no Text Size section
     *  at DOMContentLoaded, and only while the page is loading (a step on a loaded page does not wait for it). */
    @Test fun atDocumentStartTheScriptDropsItsStyleFromAPageWithNoTextSizeSection() {
        val js = TextSizeLogic.pageScript(1.25, "https://login.kosmosplus.com")
        assertTrue("only while loading", js.contains("if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded'"))
        assertTrue("a rem board keeps it", js.contains("if (document.getElementById('s-sec-text')) return;"))
        assertTrue("a px page loses it", js.contains("var r = document.getElementById('kapp-textsize'); if (r) r.remove();"))
        assertTrue("after the host check: a page the check refuses registers nothing", js.indexOf("window.top") < js.indexOf("DOMContentLoaded"))
    }

    @Test fun aPxPageIsRememberedByItsOriginAndPath() {
        assertEquals("https://login.kosmosplus.com/signin", TextSizeLogic.pageKey("https://login.kosmosplus.com/signin?next=1#x"))
        assertEquals("no path is the root", "https://leo.kosmosplus.com/", TextSizeLogic.pageKey("https://leo.kosmosplus.com"))
        assertEquals("a Mac on the local network keeps its port", "http://192.168.1.20:7777/", TextSizeLogic.pageKey("http://192.168.1.20:7777/?tab=a"))
        assertNull(TextSizeLogic.pageKey(null))
        assertNull(TextSizeLogic.pageKey("about:blank"))
        val a = TextSizeLogic.rememberPx(emptyList(), "https://a/", isPx = true)
        assertEquals(listOf("https://a/"), a)
        assertEquals("a px answer again moves it to the newest", listOf("https://b/", "https://a/"),
            TextSizeLogic.rememberPx(listOf("https://a/", "https://b/"), "https://a/", isPx = true))
        assertEquals("a rem answer forgets it (an older Mac's board updated)", emptyList<String>(), TextSizeLogic.rememberPx(a, "https://a/", isPx = false))
        assertEquals("no key changes nothing", a, TextSizeLogic.rememberPx(a, null, isPx = true))
        val full = (1..TextSizeLogic.pxPagesKept).map { "https://p$it/" }
        val more = TextSizeLogic.rememberPx(full, "https://new/", isPx = true)
        assertEquals(TextSizeLogic.pxPagesKept, more.size)
        assertEquals("the oldest is dropped", "https://p2/", more.first())
        assertEquals("https://new/", more.last())
    }

    @Test fun aPageTheStyleDoesNotReachGetsTheFactorAsItsZoom() {
        val o = "https://login.kosmosplus.com"
        assertEquals("the board's origin: the style carries it", 100, TextSizeLogic.zoomFor("https://login.kosmosplus.com/x", o, 1.375))
        assertEquals("a Mac-hosted page: the zoom carries it", 138, TextSizeLogic.zoomFor("http://192.168.1.20:7777/", o, 1.375))
        assertEquals("at a phone scale of 1.3 and 100%", 130, TextSizeLogic.zoomFor("http://mac.local:7777/", o, TextSizeLogic.factor(1.3f, 1)))
        assertEquals("before any page", 100, TextSizeLogic.zoomFor(null, o, 1.0))
    }

    @Test fun aCappedStepShowsTheSizeItDraws() {
        assertEquals("not capped: the board's label", "137.5%", TextSizeLogic.shown(1f, 4))
        assertEquals("100% (default)", TextSizeLogic.shown(1.8f, 1))
        assertEquals("at 1.8 the cap draws 2.0, which is 111% of the phone's own", "111%", TextSizeLogic.shown(1.8f, 4))
        assertEquals("Text size, 111 percent", TextSizeLogic.spokenShown(1.8f, 4))
        assertEquals("Text size, 137.5 percent", TextSizeLogic.spokenShown(1f, 4))
        assertEquals("above the cap a larger step draws the phone's own", "100%", TextSizeLogic.shown(2.2f, 3))
        assertEquals("smaller is never capped", "87.5%", TextSizeLogic.shown(2.2f, 0))
    }

    @Test fun aPxPageGetsTheFactorAsItsZoomEvenOnTheBoardsOrigin() {
        val o = "https://login.kosmosplus.com"
        assertEquals("a rem board page: the style carries it", 100, TextSizeLogic.zoomFor("https://login.kosmosplus.com/", o, 1.25))
        assertEquals("an older Mac's px board, or the sign-in step", 125, TextSizeLogic.zoomFor("https://login.kosmosplus.com/", o, 1.25, remPage = false))
        assertTrue(TextSizeLogic.isRemPage("true"))
        assertFalse("the probe's answer for a page with no Text Size section", TextSizeLogic.isRemPage("false"))
        assertFalse("no answer is not a rem page", TextSizeLogic.isRemPage(null))
        assertTrue("the probe asks for the section 0.8.41 added", TextSizeLogic.remProbe.contains("getElementById('s-sec-text')"))
        assertTrue("and the removal takes the app's own style element", TextSizeLogic.removeScript.contains("getElementById('kapp-textsize')"))
    }

    @Test fun theLabelGrowsWithTheSettingButStopsAtTheCap() {
        assertEquals(1.0, TextSizeLogic.labelScale(1.0), 0.0)
        assertEquals(1.25, TextSizeLogic.labelScale(1.25), 0.0)
        assertEquals(1.35, TextSizeLogic.labelScale(2.0), 0.0)
        assertEquals(0.875, TextSizeLogic.labelScale(0.875), 0.0)
    }

    /** Liu Kang's review of #10041, item 3: drawn text converts sp the way a measure scope does (only the density and
     *  the font scale, Compose's default table), whatever density the app provides. The app provides that same
     *  density, so the preview asks it for the sp that comes out at the board's linear size, and gets it exactly. */
    @Test fun thePreviewDrawsAtTheBoardsLinearSizeThroughTheFontTable() {
        for (f in listOf(0.875, 1.0, 1.125, 1.375, 1.6, 2.0)) {
            val app = appDensity(2.625f, f)
            val drawn = object : Density { override val density = 2.625f; override val fontScale = f.toFloat() }   // as a measure scope
            val sp = app.boardSpOf(TextSizeLogic.messageSize)                            // what boardSp gives
            assertEquals("the message at $f draws at 13 times the factor", (13.0 * f).toFloat(), with(drawn) { sp.toDp().value }, 1e-3f)
            val fixed = with(app) { 24.dp.toSp() }                                       // exactSp(24.dp)
            assertEquals("a fixed glyph stays at 24 dp at $f", 24f, with(drawn) { fixed.toDp().value }, 1e-3f)
        }
        val drawn2 = object : Density { override val density = 2.625f; override val fontScale = 2f }
        assertTrue("CONTROL: at 2.0 a 30 sp title is not doubled (Android 14's table), which is why the preview asks",
            with(drawn2) { 30.sp.toDp().value } < 45f)
        assertTrue("CONTROL: and 13 sp is not exactly 26 dp either", Math.abs(with(drawn2) { 13.sp.toDp().value } - 26f) > 0.1f)
    }

    /** The words and names the app hides or copies are the board's: if the board renames them, this goes red. */
    @Test fun theBoardStillHasWhatTheAppCopiesAndHides() {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null && !File(dir, "web/index.html").isFile) dir = dir.parentFile
        val page = File(dir ?: error("no web/index.html above ${System.getProperty("user.dir")}"), "web/index.html").readText()
        assertTrue("the board's Text Size section id", page.contains("id=\"s-sec-text\""))
        assertTrue("its Settings button, in #s-nav", Regex("<nav[^>]*id=\"s-nav\"").containsMatchIn(page) && page.contains("data-go=\"text\""))
        assertTrue("the profile menu is filled from #s-nav buttons, keyed data-pnav-sec", page.contains("id=\"pnav-settings\"") && page.contains("it.dataset.pnavSec = b.dataset.go"))
        assertTrue("the steps", page.contains("const TSZ_STEPS = [87.5, 100, 112.5, 125, 137.5];"))
        assertTrue("the default's label", page.contains("'100% (default)'"))
        assertTrue("the preview, mine", page.contains(">" + TextSizeLogic.previewMine + "<"))
        assertTrue("the preview, the agent's", page.contains(">" + TextSizeLogic.previewAgent + "<"))
        // #9831 moved a message's size into two properties; before it, the 18 line height sat on the message itself.
        val since9831 = page.contains("--msg-text-size: .8125rem; --msg-text-leading: 1.125rem;")
        val before9831 = page.lines().any { it.startsWith("#d-dmthread .msg-bd {") && it.contains("line-height: 1.125rem;") }
        assertTrue("a message is 13 on 18 at the default (before #9831 only its 18 line height is checked)", since9831 || before9831)
        assertTrue("the root rule the app's style overrides", page.contains("html { font-size: calc(100% * var(--text-scale, 1)); }"))
    }
}
