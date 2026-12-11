package io.kosmos.app.shell

import android.util.Log
import android.webkit.WebView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ScriptHandler
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import io.kosmos.app.signin.SignIn

/**
 * kosmos#10663 / #8046 (bridge-8046): the page bridge the Kosmos+ pages already speak to inside the iPhone app.
 *
 * The coordinator's pages tell the app about its session by calling `window.webkit.messageHandlers.kosmosSession
 * .postMessage({token: <string or null>})`, and they take the presence of that handler as "inside a Kosmos app" (no
 * purchase offered, nothing linking out to one). The iPhone app registers it natively. Android has no such object, so on
 * the coordinator's origin only, a document-start script defines it, forwarding to a WebMessageListener registered for
 * that origin only. Nothing is defined on any other origin (a Mac's board, any other site).
 *
 * DECISION (Liu Kang m9428): an app-only alias, no change to the pages. The pages' app paths already exist and are
 * tested. WEAKEST PART, named on kosmos-relay#975: the page then believes Android is the iPhone app by name, so a future
 * branch on the pages that names only the iPhone would reach Android with nobody choosing it.
 *
 * This file carries the message across and checks where it came from. What the app does with a sign-in or a sign-out is
 * [onMessage]'s, and is wired by signout-8046 (#10662).
 */
object PageBridge {

    /** The object WebMessageListener puts on the page (allowed origins only), which the alias forwards to. */
    const val listenerName = "kosmosAndroidSession"

    /** What the page told the app. */
    sealed interface Message {
        data class SignedIn(val token: String) : Message
        data object SignedOut : Message
    }

    /** Why a message was dropped: logged by this name, never with what the message held. */
    enum class Drop { WRONG_ORIGIN, SUBFRAME, UNREADABLE }

    /**
     * The alias, run at document start. It checks the origin and the main frame itself as well (the WebView already
     * restricts it to [coordinatorOrigin]), never replaces a `window.webkit` a page already has, and sends a flat
     * string ("out", or "in:" and the token) so the app reads no JSON from the page.
     */
    fun aliasScript(coordinatorOrigin: String): String? {
        val origin = SignIn.pageOrigin(coordinatorOrigin) ?: return null
        // An origin is a scheme, a host and a port: anything else would not be safe inside the quotes, so none is made.
        if (!origin.all { it in 'a'..'z' || it in '0'..'9' || it in ".:/-" }) return null
        val quoted = "'$origin'"
        return "(function () { try {" +
            " if (location.origin !== $quoted || window.top !== window) return;" +
            " if (window.webkit) return;" +
            " var l = window.$listenerName; if (!l || typeof l.postMessage !== 'function') return;" +
            " var h = { postMessage: function (m) { var t = m && m.token;" +
            " if (t === null) l.postMessage('out');" +
            " else if (typeof t === 'string' && t) l.postMessage('in:' + t); } };" +
            " Object.defineProperty(window, 'webkit', { value: Object.freeze({ messageHandlers: Object.freeze({ kosmosSession: Object.freeze(h) }) }) });" +
            " } catch (e) {} })();"
    }

    /** The origins the listener and the alias are registered for: the coordinator's alone. */
    fun allowedOrigins(coordinatorOrigin: String): Set<String> = setOfNotNull(SignIn.pageOrigin(coordinatorOrigin))

    /**
     * What a message means, or why it is dropped: only from the coordinator's origin, only from the main frame, and
     * only "out" or "in:" followed by a token with no space in it.
     */
    fun read(data: String?, sourceOrigin: String?, isMainFrame: Boolean, coordinatorOrigin: String): Pair<Message?, Drop?> {
        val want = SignIn.pageOrigin(coordinatorOrigin)
        val from = sourceOrigin?.let { SignIn.pageOrigin(it) }
        if (want == null || from == null || from != want) return null to Drop.WRONG_ORIGIN
        if (!isMainFrame) return null to Drop.SUBFRAME
        return when {
            data == "out" -> Message.SignedOut to null
            data != null && data.startsWith("in:") -> {
                val t = data.removePrefix("in:")
                if (t.isNotEmpty() && t.length <= 4096 && t.none { it.isWhitespace() || it.isISOControl() }) Message.SignedIn(t) to null
                else null to Drop.UNREADABLE
            }
            else -> null to Drop.UNREADABLE
        }
    }

    /**
     * Registers the listener and the alias on [webView]. Returns false (and nothing is registered) when the WebView
     * lacks either feature: the pages then treat the app as plain web, as before. [addListener] and [addStart] are
     * passed in so a test can see what is registered and for which origins.
     */
    fun install(
        webView: WebView,
        coordinatorOrigin: String,
        onMessage: (Message) -> Unit,
        supported: () -> Boolean = {
            runCatching {
                WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) &&
                    WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
            }.getOrDefault(false)
        },
        addListener: (String, Set<String>, WebViewCompat.WebMessageListener) -> Unit = { name, origins, l ->
            WebViewCompat.addWebMessageListener(webView, name, origins, l)
        },
        addStart: (String, Set<String>) -> ScriptHandler? = { script, origins ->
            WebViewCompat.addDocumentStartJavaScript(webView, script, origins)
        },
    ): Boolean {
        val origins = allowedOrigins(coordinatorOrigin)
        val script = aliasScript(coordinatorOrigin)
        if (origins.isEmpty() || script == null || !supported()) {
            Log.i(TAG, "page bridge not installed: this WebView lacks the features")
            return false
        }
        addListener(listenerName, origins, listener(coordinatorOrigin, onMessage))
        addStart(script, origins)
        return true
    }

    /** The listener: each message read by [read]; a dropped one is logged by its reason only. */
    fun listener(coordinatorOrigin: String, onMessage: (Message) -> Unit) =
        WebViewCompat.WebMessageListener { _: WebView, message: WebMessageCompat, sourceOrigin: android.net.Uri, isMainFrame: Boolean, _: JavaScriptReplyProxy ->
            handle(message.data, sourceOrigin.toString(), isMainFrame, coordinatorOrigin, onMessage)
        }

    /** One message: handed on when [read] accepts it, else dropped and logged by its reason only. The drop is returned. */
    fun handle(data: String?, sourceOrigin: String?, isMainFrame: Boolean, coordinatorOrigin: String, onMessage: (Message) -> Unit,
               log: (String) -> Unit = { Log.w(TAG, it) }): Drop? {
        val (m, drop) = read(data, sourceOrigin, isMainFrame, coordinatorOrigin)
        if (m != null) onMessage(m) else log("page bridge dropped a message: ${drop?.name}")
        return drop
    }

    private const val TAG = "KosmosPageBridge"
}
