package io.kosmos.app.shell

import io.kosmos.app.signin.SignIn
import java.util.Locale

/**
 * kosmos#8046 (the Android half of #9832): the app's own text size control, at the top of the Settings tab.
 * Pure Kotlin, so TextSizeLogicTest proves it on a plain JVM; TextSizePanel and the Compose root are the thin wiring.
 *
 * The calls are the iPhone's (Angel and Mona Lisa on #9832): five positions with the board's labels, relative to the
 * phone's own text size, saved on this phone only, applied at once, with a reset. Android's font scale is a plain
 * multiplier, so here the labels are exact ratios (the iPhone's are places on iOS's ladder).
 *
 * One number drives everything, [factor]: the phone's font scale times the step, capped at [largestTotal]. Compose
 * text gets it as LocalDensity's fontScale; board pages get it as the root font size ([pageScript]), which is the
 * board's own #9468 rule (every size in rem follows; the px it kept for badges and avatars stays fixed). So the
 * preview and a direct message are the same size by construction (the #9831 lesson): the preview asks for the sp
 * that draws at the board's linear size (TextSizePanel.boardSp), because Compose's text goes through Android 14's
 * non-linear font table (TextSizePanel.appDensity).
 */
object TextSizeLogic {
    /** The five positions, as on the board: one smaller, the default, three larger. */
    val steps = listOf(0.875, 1.0, 1.125, 1.25, 1.375)

    /** The board's labels for the same five positions, word for word (web/index.html drawTextSize). */
    val labels = listOf("87.5%", "100% (default)", "112.5%", "125%", "137.5%")

    const val defaultStep = 1

    /** Angel's Android cap (#9832): the total never goes past 2.0 until an Android #8200 is measured. A phone already
     *  above it is left as the phone set it. */
    const val largestTotal = 2.0

    /** The same key and meaning as the iPhone (kosmos.textSizeStep, a position 0 to 4), in the app's preferences. */
    const val storeKey = "kosmos.textSizeStep"

    /** The board's preview sentences, word for word: mine first, then the agent's. */
    const val previewMine = "Can you send me the notes from this morning?"
    const val previewAgent = "Yes. They are in your Files, with the three decisions at the top."

    /** A real message's size and line height on the board at 100% (--msg-text-size .8125rem, --msg-text-leading
     *  1.125rem, at the WebView's 16px root): the preview draws these times [factor], as the page does. That is a
     *  direct message (#d-dmthread .msg-bd), as on the board's own preview; a project room's message is 15 on 24. */
    const val messageSize = 13.0
    const val messageLeading = 18.0

    /** A stored step, read safely: anything that is not one of the five positions is the default. */
    fun step(stored: Int?): Int = if (stored != null && stored in steps.indices) stored else defaultStep

    /** The phone's own scale, read safely: an unreadable one is 1. */
    fun phone(fontScale: Float): Double =
        fontScale.toDouble().takeIf { it.isFinite() && it > 0.0 } ?: 1.0

    /** The scale to draw at, from the phone's own font scale and the chosen step. */
    fun factor(phoneScale: Float, step: Int): Double {
        val p = phone(phoneScale)
        val moved = p * steps[step(step)]
        if (moved <= p) return moved                       // smaller, or the phone's own: never capped
        return maxOf(p, minOf(moved, largestTotal))        // larger: up to the cap, never below the phone's own
    }

    /** The step a tap moves to: the nearest step that way that draws a different size, or null when none does (the
     *  iPhone's review 1 and 3: a tap that changes only the label is a dead tap, and a step past an equal one counts). */
    fun smallerStep(phoneScale: Float, step: Int): Int? {
        val s = step(step)
        val now = factor(phoneScale, s)
        return (s - 1 downTo 0).firstOrNull { factor(phoneScale, it) != now }
    }

    fun largerStep(phoneScale: Float, step: Int): Int? {
        val s = step(step)
        val now = factor(phoneScale, s)
        return (s + 1 until steps.size).firstOrNull { factor(phoneScale, it) != now }
    }

    fun showsReset(step: Int): Boolean = step(step) != defaultStep

    /** Mona Lisa's second footer sentence: shown when the cap, not the last position, keeps the plus off, and on a
     *  phone already above the cap. */
    fun showsCapNote(phoneScale: Float, step: Int): Boolean =
        phone(phoneScale) > largestTotal || (largerStep(phoneScale, step) == null && step(step) < steps.lastIndex) ||
            shown(phoneScale, step) != labels[step(step)]   // the last position, capped: its odd number needs the reason

    const val footer = "Makes the text larger or smaller everywhere in Kosmos on this phone. It starts from your phone's own text size."
    const val capNote = "This is the largest size Kosmos can show for now."

    /** The label to show: the step's own, unless the cap draws less than it names, then the size actually drawn
     *  against the phone's own, as a whole percentage (review 4: at a phone scale of 1.8, "137.5%" drew 111%). */
    fun shown(phoneScale: Float, step: Int): String {
        val s = step(step)
        val drawn = factor(phoneScale, s) / phone(phoneScale)
        return if (Math.abs(drawn - steps[s]) < 1e-9) labels[s] else Math.round(drawn * 100).toString() + "%"
    }

    /** TalkBack's words for [shown]: "Text size, 112.5 percent". */
    fun spokenShown(phoneScale: Float, step: Int): String {
        val s = shown(phoneScale, step)
        return "Text size, " + s.substringBefore("%") + " percent" + s.substringAfter("%")   // keeps " (default)"
    }

    /** The factor as CSS reads it: a plain decimal, never a locale's comma. */
    fun cssNumber(factor: Double): String = String.format(Locale.ROOT, "%.4f", factor).trimEnd('0').trimEnd('.')

    /** The style board pages get. The root font size is the app's factor alone: the Mac's own Text Size (the board's
     *  --text-scale) does not reach pages in the app, so "100%" here means what the phone gives. The ways into the
     *  board's own Text Size are hidden in the app (its Settings button, and the profile menu's copy that pnavFill
     *  makes from that button), so there are not two controls called Text Size. The section itself is left alone: a
     *  ?sec=text address then shows the board's control rather than an empty page. */
    fun pageCss(factor: Double): String =
        "html { font-size: calc(100% * " + cssNumber(factor) + ") !important; } " +
            "#s-nav [data-go=\"text\"] { display: none !important; } " +
            // Its own rule: a WebView without :has() drops only this one, not the button's (review 2).
            "#pnav-settings li:has(> [data-pnav-sec=\"text\"]) { display: none !important; }"

    /** Whether a page is a board page that gets the style: the coordinator's own origin, or one of the person's Macs
     *  (https://<mac>.<relay domain>/, where the coordinator's sign-in opens the board), by the shell's rule
     *  ShellLoad.isMacHost. That rule accepts any one valid label under the relay domain, so a non-board host such as
     *  community.<relay domain> also counts here; the rem probe after its load (it has no Text Size section) takes the
     *  style off and gives the zoom the factor. A coordinator with no relay domain (http, a port, two labels) has
     *  no Mac pages, the same as [scriptOrigins]. */
    fun appliesTo(pageUrl: String?, coordinatorOrigin: String): Boolean {
        val want = SignIn.pageOrigin(coordinatorOrigin) ?: return false
        val page = pageUrl?.let { SignIn.pageOrigin(it) } ?: return false
        if (page == want) return true
        val coordinator = coordinatorHost(coordinatorOrigin) ?: return false
        val host = httpsHost(page) ?: return false
        return ShellLoad.isMacHost(host, coordinator)
    }

    /** The document-start script's origin rules: the coordinator's origin and every https host under its relay domain
     *  (WebView's "*." rule: a Mac's name is not known before it is opened). The script itself puts the style on only
     *  where [pageScript]'s host check passes, so the other hosts that rule reaches are left alone. Empty when the
     *  coordinator's origin cannot be read. */
    fun scriptOrigins(coordinatorOrigin: String): Set<String> {
        val want = SignIn.pageOrigin(coordinatorOrigin) ?: return emptySet()
        val domain = coordinatorHost(coordinatorOrigin)?.substringAfter('.') ?: return setOf(want)
        return setOf(want, "https://*.$domain")
    }

    /** Whether the document-start rule ([scriptOrigins]) reaches this page: the coordinator's origin, or an https
     *  host on the default port under the relay domain (not the bare domain: "*." needs a label). */
    fun inScriptRule(pageUrl: String?, coordinatorOrigin: String): Boolean {
        val want = SignIn.pageOrigin(coordinatorOrigin) ?: return false
        val page = pageUrl?.let { SignIn.pageOrigin(it) } ?: return false
        if (page == want) return true
        val domain = coordinatorHost(coordinatorOrigin)?.substringAfter('.') ?: return false
        val host = httpsHost(page) ?: return false
        return host.endsWith(".$domain")
    }

    /** The coordinator's host when it has a relay domain (https, the default port, at least three labels, only the
     *  letters a host name holds), as ShellLoad.isMacHost reads it; null otherwise. The one place both [appliesTo] and
     *  [scriptOrigins] get it from. */
    private fun coordinatorHost(coordinatorOrigin: String): String? {
        val origin = SignIn.pageOrigin(coordinatorOrigin) ?: return null
        val host = httpsHost(origin) ?: return null
        val labels = host.split(".")
        if (labels.size < 3 || labels.any { it.isEmpty() }) return null
        return if (host.all { it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '.' }) host else null
    }

    /** The host of an origin that is https on the default port (pageOrigin keeps only a port that is not), else null. */
    private fun httpsHost(origin: String): String? {
        if (!origin.startsWith("https://")) return null
        val host = origin.removePrefix("https://")
        return if (host.isEmpty() || host.contains(':')) null else host
    }

    /** The WebView's text zoom for a page: 100 on the board's origin, where [pageCss] carries the factor (so it is
     *  counted once), and the factor itself anywhere else (a Mac-hosted board page), which the style does not reach.
     *  Setting it, not leaving the default, counts the phone's scale exactly once whatever the WebView's default is
     *  (review 3: a zoom pinned at 100 everywhere would have dropped the phone's own size on those pages). */
    fun zoomFor(pageUrl: String?, coordinatorOrigin: String, factor: Double, remPage: Boolean = true): Int =
        if (remPage && appliesTo(pageUrl, coordinatorOrigin)) 100 else Math.round(factor * 100).toInt()

    /** Review 5: the root rule reaches only a board that sizes its text in rem (0.8.41 and later, which also has the
     *  board's own Text Size section). An older Mac's board, or another page on the origin (the sign-in step), is px:
     *  there the style comes off and the zoom carries the factor, so the phone's own size is never lost. */
    const val remProbe = "(function () { return !!document.getElementById('s-sec-text'); })()"
    fun isRemPage(probeAnswer: String?): Boolean = probeAnswer?.trim() == "true"

    /** Liu Kang's review of #10041, item 1: a page that answered px is remembered, so its next load starts with the
     *  zoom at the factor (as a px page needs) rather than at 100 until the after-load check, which made its text jump.
     *  The key is the page's origin and path (an address's query and fragment do not change what the page is, and are
     *  never kept, so a pass in either is not written down), or null for an address that has no origin. It is taken
     *  from the address when the probe answers; a page that changes its own address after it starts (history
     *  pushState) is remembered under the new one, which its next load may not start with: it then changes once, as
     *  an unknown page does. Kept in the app's own preferences (no backup), with the person's Macs' names. */
    fun pageKey(pageUrl: String?): String? {
        val origin = pageUrl?.let { SignIn.pageOrigin(it) } ?: return null
        val path = runCatching { java.net.URI(pageUrl).rawPath }.getOrNull()?.takeIf { it.isNotEmpty() } ?: "/"
        return origin + path
    }

    /** At most this many px pages are remembered (the sign-in step and a few older Macs' boards). */
    const val pxPagesKept = 16
    const val pxPagesKey = "kosmos.textSizePxPages"

    /** The remembered px pages after a probe answered for [key]: added (as the newest) when it is px, removed when it
     *  is rem (an older Mac's board updated to 0.8.41 or later), the oldest dropped past [pxPagesKept]. */
    fun rememberPx(pages: List<String>, key: String?, isPx: Boolean): List<String> {
        if (key == null) return pages
        val rest = pages.filter { it != key }
        return if (isPx) (rest + key).takeLast(pxPagesKept) else rest
    }
    /** Takes the app's style off the page (the board has no frames, so the top document is the whole of it, as for
     *  [pageScript]; review 11). */
    const val removeScript = "(function () { var s = document.getElementById('kapp-textsize'); if (s) s.remove(); })()"

    /** Quoted for a single-quoted JavaScript string. */
    private fun js(text: String): String = text.replace("\\", "\\\\").replace("'", "\\'")

    /** The script's own check of where it runs, ahead of [scriptOrigins]' wider rule (review of the Mac-host fix): the
     *  top document only, on the coordinator's origin or on an https host on the default port that is exactly one
     *  label under the relay domain. Anywhere else (a host of several labels, the bare domain, a frame) the style is
     *  never put on, so nothing has to be taken off and no page draws at the factor twice. The shell's isMacHost also
     *  refuses a label that starts or ends with '-' or is punycode; those pass this check and lose the style after
     *  their load ([inScriptRule]). Empty when no coordinator is given (a step on a page already known to be a board page). */
    private fun hostCheck(coordinatorOrigin: String?): String {
        if (coordinatorOrigin == null) return ""
        val want = SignIn.pageOrigin(coordinatorOrigin) ?: return "return;"
        val domain = coordinatorHost(coordinatorOrigin)?.substringAfter('.')
        val mac = if (domain == null) "false" else
            "(location.protocol === 'https:' && location.port === '' && /^[a-z0-9-]{1,63}${'$'}/.test(h.slice(0, -${domain.length + 1})) && h.slice(-${domain.length + 1}) === '.${js(domain)}')"
        return "if (window !== window.top) return; var h = location.hostname.toLowerCase(); " +
            "if (!(location.origin === '${js(want)}' || $mac)) return;"
    }

    /** The control's value label and heading grow with the setting up to this much, then stop, so the label never
     *  wraps (the iPhone caps it at xxxLarge, about 1.35 times; only the two glyphs are fixed, Mona Lisa on #9832). */
    const val labelGrowsTo = 1.35
    fun labelScale(factor: Double): Double = minOf(maxOf(factor, 0.0), labelGrowsTo)

    /** The script that puts [pageCss] on the page: at document start (before the first paint) and again on each
     *  step, replacing its own style element. Waits for the root element when it is not there yet. Run while the page
     *  is still loading (document start), it also takes its own style off at DOMContentLoaded when the page has no
     *  Text Size section, as [remProbe] would after the load (Liu Kang's review of #10041, item 1): a px page's few rem
     *  sizes are then not drawn at the factor on top of its zoom while the rest of it loads. The section is in the
     *  board's static markup (web/index.html), so it is there by DOMContentLoaded on every rem board. */
    fun pageScript(factor: Double, coordinatorOrigin: String? = null): String {
        val css = js(pageCss(factor))
        return """
        (function () {
          ${hostCheck(coordinatorOrigin)}
          if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () {
            if (document.getElementById('s-sec-text')) return;
            var r = document.getElementById('kapp-textsize'); if (r) r.remove();
          });
          function put() {
            var s = document.getElementById('kapp-textsize');
            if (!s) { s = document.createElement('style'); s.id = 'kapp-textsize'; (document.head || document.documentElement).appendChild(s); }
            s.textContent = '$css';
          }
          if (document.documentElement) { put(); return; }
          new MutationObserver(function (m, o) {
            if (document.documentElement) { o.disconnect(); put(); }
          }).observe(document, { childList: true });
        })();
        """.trimIndent()
    }
}
