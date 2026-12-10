package io.kosmos.app.shell

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.kosmos.app.signin.SignIn

/**
 * kosmos#8046 slice 1 (hybrid shell): the Android glue that hosts the board in one WebView, ported from
 * ContentView.swift's BoardWeb + navigation delegate. All of its DECISIONS live in the pure, unit-tested
 * objects it calls (BoardWebRouting / ShellLink for routing, ShellLoad for load failures, BoardScripts +
 * SignIn for the document-start session hand-over); this file is the thin platform wiring over them, verified
 * by compiling and — the parts a compiler cannot see — on a device (the signed debug APK handed to Josh).
 *
 * Weakest parts, device-verified, named here and on the plan:
 *  - Document-start injection uses androidx.webkit's addDocumentStartJavaScript, which needs a recent WebView
 *    (WebViewFeature.DOCUMENT_START_SCRIPT). On a device whose WebView lacks it the session hand-over cannot run
 *    before the page's restore() reads localStorage (the iOS review-round-4 hazard); [applyStartScripts] reports
 *    whether it armed, so the host can fall back. The fallback itself is a later increment + decision.
 *  - The script-handler lifecycle (remove-all then re-add on a session change) mirrors iOS removeAllUserScripts;
 *    its timing against an in-flight load is observable only at runtime.
 */

/** Routes main-frame links and reports main-frame load failures, delegating to the tested logic. */
class BoardWebViewClient(
    private val context: Context,
    private val coordinatorOrigin: String,
    private val isOnline: () -> Boolean,
    private val onLoadFailure: (ShellLoad.LoadFailure, String?) -> Unit,
    private val onMainFrameFinished: () -> Unit = {},
    /** kosmos#8046 agents: the address a main-frame page settled on, and whether its load failed, so the Agents tab
     *  knows which Mac the board is on. */
    private val onPageUrl: (url: String?, failed: Boolean) -> Unit = { _, _ -> },
    private val onMainFrameStarted: (String?) -> Unit = {},
    /** A main-frame load that did not get a 2xx page (an HTTP error, or no answer): its address. kosmos#8046 text
     *  size, Liu Kang's review of #10041: such a page (the relay's offline page) is not remembered as px. */
    private val onMainFrameNotOk: (String) -> Unit = {},
    /** The page's history changed (a load, a pushState, a back): the host re-reads canGoBack for the Back key. */
    private val onHistory: () -> Unit = {},
    /** The renderer died (a crash, or the system took it back for memory): the host drops this WebView for a new one. */
    private val onRendererGone: () -> Unit = {},
) : WebViewClient() {

    /** Handled (true), so Android does not end the whole app with the renderer (API 26 and later; iteration 7 review).
     *  This WebView cannot be used again: the host builds a fresh one (BoardRendererTest). */
    @android.annotation.TargetApi(26)
    override fun onRenderProcessGone(view: WebView, detail: android.webkit.RenderProcessGoneDetail): Boolean {
        onRendererGone()
        return true
    }

    override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
        super.doUpdateVisitedHistory(view, url, isReload)
        onHistory()
    }

    /** The main-frame load in progress failed (onReceivedError), until the next one starts. */
    private var mainFrameFailed = false

    /** The main-frame address loading now, so a certificate error ([onReceivedSslError], which says no frame) is
     *  told apart from one in a picture or a frame. */
    private var mainFrameUrl: String? = null

    override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
        super.onPageStarted(view, url, favicon)
        mainFrameFailed = false
        mainFrameUrl = url
        onMainFrameStarted(url) // kosmos#8046 text size: the zoom for this page's origin
    }

    private val coordinatorHost: String? = runCatching { Uri.parse(coordinatorOrigin).host }.getOrNull()

    override fun onPageFinished(view: WebView, url: String?) {
        super.onPageFinished(view, url)
        // kosmos#8046 no-blue ruling: re-skin the coordinator's sign-in step in Kosmos colours (SignInTheme, scoped to it).
        // Only on the coordinator's own pages: a Mac-hosted page carrying the same id is never re-skinned.
        if (SignInTheme.appliesTo(url, coordinatorOrigin)) view.evaluateJavascript(SignInTheme.script, null)
        onPageUrl(url, mainFrameFailed)
        onMainFrameFinished()
    }

    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        // A frame inside the page: https and about:blank / about:srcdoc only (ShellLink.allowsSubframe), so a frame
        // cannot do what the main frame may not. Refused ones are swallowed.
        if (!request.isForMainFrame) return !ShellLink.allowsSubframe(request.url.toString())
        val url = request.url.toString()
        // kosmos#8046 hand-off: a tap on the sign-in page's "Open my Kosmos" link opens OpenAddressActivity, and nothing else.
        if (request.hasGesture() && !request.isRedirect && ShellLink.handOffPackage(url) != null) {
            return handOff(url)
        }
        return when (BoardWebRouting.mainFrameDecision(url, coordinatorOrigin, request.hasGesture(), request.isRedirect)) {
            ShellLink.LinkDecision.IN_APP -> false            // let the WebView load it
            ShellLink.LinkDecision.EXTERNAL -> { openExternally(url); true }
            ShellLink.LinkDecision.BLOCK -> true              // swallow it
        }
    }

    override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
        super.onReceivedHttpError(view, request, errorResponse)
        if (request.isForMainFrame) onMainFrameNotOk(request.url.toString())
    }

    /** A certificate the WebView refuses: never proceeded past (the default cancels), and when it is the page being
     *  loaded, the failure pane says so instead of a blank page under a spinner (iteration 2 review). */
    override fun onReceivedSslError(view: WebView, handler: android.webkit.SslErrorHandler, error: android.net.http.SslError) {
        handler.cancel()
        val url = error.url ?: return
        if (!ShellLoad.certErrorIsThePage(url, mainFrameUrl, view.url)) return
        mainFrameFailed = true
        onMainFrameNotOk(url)
        val host = runCatching { Uri.parse(url).host }.getOrNull()
        onLoadFailure(ShellLoad.certificateFailure(isOnline()), host)
    }

    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (!request.isForMainFrame) return
        mainFrameFailed = true
        onMainFrameNotOk(request.url.toString())
        val failure = ShellLoad.classify(isOnline(), error.errorCode, request.url.host, coordinatorHost)
        onLoadFailure(failure, request.url.host)
    }

    companion object {
        /** The activity the sign-in page's hand-off opens (AndroidManifest; io.kosmos.app.OpenAddressActivity). */
        const val OPEN_ADDRESS_ACTIVITY = "io.kosmos.app.OpenAddressActivity"
    }

    /** Hands an intent:// link to OpenAddressActivity when it names this app; anything else is swallowed (true). */
    private fun handOff(url: String): Boolean {
        val pkg = ShellLink.handOffPackage(url)
        if (pkg != context.packageName) return true
        runCatching {
            val intent = Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
            intent.component = ComponentName(context.packageName, OPEN_ADDRESS_ACTIVITY)
            // The page wrote this intent: none of its flags (URI grants among them), selector or clip data is kept.
            intent.selector = null
            intent.clipData = null
            intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
            context.startActivity(intent)
        }
        return true
    }

    private fun openExternally(url: String) {
        runCatching {
            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
        // No app to open it: nothing happens, which is the same "swallowed" outcome as BLOCK.
    }
}

/**
 * Applies the board's document-start scripts (BoardScripts.startScripts) and re-applies them when the app's
 * session changes, mirroring iOS BoardWeb.sessionChanged (remove all, then add the current set). Holds the
 * ScriptHandlers so a change can remove the old ones first.
 */
class BoardSessionScripts(
    private val webView: WebView,
    private val coordinatorOrigin: String,
) {
    private val handlers = mutableListOf<ScriptHandler>()

    /** True if the scripts were armed at document-start; false when the WebView is too old for the feature. */
    fun apply(session: String?, forget: List<String> = emptyList()): Boolean {
        // A WebView too old for start scripts loads the board without the app's session (signed out), so it is said in
        // the log rather than nowhere (iteration 4 review). Android System WebView updates itself, so it is rare.
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            android.util.Log.w("KosmosShell", "this WebView cannot run start scripts; the board opens without the app's session")
            return false
        }
        val origin = SignIn.pageOrigin(coordinatorOrigin) ?: return false
        handlers.forEach { it.remove() }
        handlers.clear()
        val allowed = setOf(origin)
        for (script in BoardScripts.startScripts(session, forget, coordinatorOrigin)) {
            handlers.add(WebViewCompat.addDocumentStartJavaScript(webView, script, allowed))
        }
        return true
    }
}

/**
 * kosmos#8046 text size: the app's text size on board pages (TextSizeLogic.pageScript), at document start under the
 * relay domain (TextSizeLogic.scriptOrigins) and, on a step, on the page shown now. Holds its one ScriptHandler, so a step replaces it. Kept apart
 * from [BoardSessionScripts] so a session change and a size change never remove each other's scripts.
 */
class BoardTextSizeScript(
    private val webView: WebView,
    private val coordinatorOrigin: String,
    /** Whether this WebView can run document-start scripts. Passed in so a test does not depend on what the feature
     *  check does in Robolectric's sandbox (review 7); a check that throws counts as no. */
    private val documentStart: () -> Boolean = {
        runCatching { WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) }.getOrDefault(false)
    },
    /** The page's load progress; passed in because Robolectric's WebView does not keep one (review 11). */
    private val progress: () -> Int = { webView.progress },
    /** Adds a document-start script; passed in so a test can watch a step remove the old one and add the new one. */
    private val addStart: (String, Set<String>) -> ScriptHandler = { script, origins ->
        WebViewCompat.addDocumentStartJavaScript(webView, script, origins)
    },
    /** The px pages remembered on this phone (TextSizeLogic.rememberPx), and where a change to them is saved. */
    rememberedPx: List<String> = emptyList(),
    private val savePx: (List<String>) -> Unit = {},
) {
    private var pxPages: List<String> = rememberedPx
    private var handler: ScriptHandler? = null
    private var applied: Double? = null
    /** Whether the page shown now sizes its text in rem (the probe after load); assumed until it answers. */
    private var remPage = true
    /** Counts main-frame loads, so a probe answer that arrives after the next load has started is dropped (review 6). */
    private var load = 0
    /** The load whose after-load check was skipped because its progress was under 100 (Liu Kang's review of #10041,
     *  item 2); null when none waits. */
    private var waiting: Int? = null
    /** The page key the current load started with, the load (if any) known not to be a 2xx page, and an error that
     *  came for a page key before its load started (WebView may report a main frame's HTTP error before onPageStarted). */
    private var startedKey: String? = null
    private var notOkLoad = -1
    private var notOkBeforeStart: String? = null

    /** Arms the size for every later load, and puts it on the page shown now (the style on a rem board page, the zoom
     *  on any other). The same factor twice does nothing (the launch arms it, then the first effect run repeats it).
     *  At the launch no page is shown yet, so the zoom is the factor until the board's load starts and sets 100. */
    fun apply(factor: Double) {
        if (applied == factor) return
        applied = factor
        webView.settings.textZoom = TextSizeLogic.zoomFor(webView.url, coordinatorOrigin, factor, remPage)
        val script = TextSizeLogic.pageScript(factor, coordinatorOrigin)
        val origins = TextSizeLogic.scriptOrigins(coordinatorOrigin)
        if (origins.isNotEmpty() && documentStart()) {
            handler?.remove()
            handler = addStart(script, origins)
        }
        if (remPage && TextSizeLogic.appliesTo(webView.url, coordinatorOrigin)) webView.evaluateJavascript(script, null)
    }

    /** A main-frame load starts: its zoom follows its origin (review 3), as a rem page until the probe says otherwise,
     *  unless this page answered px before (Liu Kang's review of #10041, item 1): then it starts at the factor, so its
     *  text does not jump when the check after the load answers. */
    fun started(url: String?, factor: Double) {
        load++
        waiting = null
        startedKey = TextSizeLogic.pageKey(url)
        notOkLoad = if (startedKey != null && startedKey == notOkBeforeStart) load else -1
        notOkBeforeStart = null
        remPage = TextSizeLogic.pageKey(url) !in pxPages
        webView.settings.textZoom = TextSizeLogic.zoomFor(url, coordinatorOrigin, factor, remPage)
    }

    /** After a page on the board's origin finishes: ask whether it sizes its text in rem (review 5). If it does not
     *  (an older Mac's board, the sign-in step), take the style off and let the zoom carry the factor. If it does and
     *  the WebView has no document-start feature, put the style on now (review 1). */
    fun afterLoad(factor: Double) {
        if (!TextSizeLogic.appliesTo(webView.url, coordinatorOrigin)) {
            // A page the script's own host check let through that the shell's rule refuses (a punycode label, or one
            // that starts or ends with '-'): its zoom already carries the factor, so the style comes off.
            if (TextSizeLogic.inScriptRule(webView.url, coordinatorOrigin)) webView.evaluateJavascript(TextSizeLogic.removeScript, null)
            return
        }
        // A finish delivered after the next load started would probe that half-loaded page (review 10): skip it.
        // Android does not promise progress is 100 when a finish arrives, so the skipped check waits for the page
        // shown now to reach 100 ([progressed]) rather than for its next finish (Liu Kang's review of #10041, item 2).
        if (progress() < 100) { waiting = load; return }
        probe(factor)
    }

    /** A main-frame load of [url] did not get a 2xx page (BoardWebViewClient's onMainFrameNotOk): what its probe answers
     *  is not remembered, so an error page at a computer's address (the relay's offline page, its server restarting)
     *  does not mark that address px. Matched by page key, whether it comes before or after the load's start. An error
     *  for the page key shown now cannot be told from one for its next load of the same address (a retry) that has
     *  not started yet, so it vetoes both: the cost of a wrong guess is one clean px answer not saved, which the next
     *  load saves. */
    fun mainFrameNotOk(url: String) {
        val key = TextSizeLogic.pageKey(url) ?: return
        if (key == startedKey) notOkLoad = load
        notOkBeforeStart = key
    }

    /** The WebView's progress for the page shown now (WebChromeClient.onProgressChanged): at 100, a check [afterLoad]
     *  skipped since the current load started runs now, on the 100 it was given (not a second read of the progress,
     *  which could lag the callback). A new load clears a waiting check. A finish for the previous load that arrives
     *  after this one started is also counted as this load's, so this load may be probed twice, which is harmless: the
     *  answer is idempotent. */
    fun progressed(percent: Int, factor: Double) {
        if (percent < 100 || waiting != load) return
        probe(factor)
    }

    /** Asks the page shown now whether it is a rem board; the answer comes to [probeAnswered]. */
    private fun probe(factor: Double) {
        waiting = null
        if (applied == null) applied = factor   // defensive: the WebView's factory arms it before the first load
        val asked = load
        webView.evaluateJavascript(TextSizeLogic.remProbe) { answer -> probeAnswered(answer, asked) }
    }

    /** The probe's answer for load [asked]. Dropped when another load has started since; otherwise it uses the newest
     *  factor (a step may have come while it was asked, review 6) and sets both the style and the zoom for what the
     *  page is, so neither is left from an earlier answer: a rem answer always puts the style back on (an earlier
     *  answer may have taken it off, review 7). Internal so the test can answer it by hand. */
    internal fun probeAnswered(answer: String?, asked: Int) {
        if (asked != load) return
        val factor = applied ?: return
        remPage = TextSizeLogic.isRemPage(answer)
        // Only a clear answer about a real page is remembered: a probe that failed (null, an error) is px for this load,
        // as before, and so is a page that was not a 2xx answer ([mainFrameNotOk]), but neither is saved, so a rem
        // board is not stored as px by one bad answer and started at the factor twice on its next load.
        val clear = answer?.trim()
        if ((clear == "true" || clear == "false") && notOkLoad != asked) {
            val kept = TextSizeLogic.rememberPx(pxPages, TextSizeLogic.pageKey(webView.url), clear == "false")
            if (kept != pxPages) { pxPages = kept; savePx(kept) }
        }
        webView.settings.textZoom = TextSizeLogic.zoomFor(webView.url, coordinatorOrigin, factor, remPage)
        if (!remPage) webView.evaluateJavascript(TextSizeLogic.removeScript, null)
        else webView.evaluateJavascript(TextSizeLogic.pageScript(factor, coordinatorOrigin), null)   // replaces its own element: idempotent
    }

    /** The load the next probe belongs to (for the test). */
    internal val currentLoad: Int get() = load
    /** Whether a skipped after-load check is waiting for 100 (for the test). */
    internal val checkWaiting: Boolean get() = waiting != null
}
