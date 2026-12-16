package io.kosmos.app.shell

/**
 * kosmos#8046 (Josh's no-blue ruling, relayed 16:49 on 2026-11-25): the Android sign-in card is the coordinator's own
 * page (login.kosmosplus.com), not the board, so the board's light-ground rule never reaches it. This is the Android
 * stopgap: after that page loads, a stylesheet re-skins its sign-in step in Kosmos colours (cream ground, white card,
 * gold accents, no blue). It is scoped to the sign-in step (#step-email) so the signed-in board on the same host is
 * untouched. Reversible: delete the call in BoardWebViewClient.onPageFinished.
 *
 * The coordinator page keeps its colours in CSS custom properties on :root, so the override sets those first and
 * then the few fixed colours (the body gradient, the card, the chip) that do not read them. The link colour leaves out
 * .addr: the Open my Kosmos button is a link too, and brown on its gold is too faint to read (kosmos#11319).
 */
object SignInTheme {

    /** The stylesheet the sign-in step takes, in Kosmos colours. */
    val css: String = """
        :root { --bg: #faf9f7; --card: #ffffff; --field: #ffffff; --field-line: #d9d2c3; --ink: #1d1a14;
          --muted: #6b6356; --line: #e4ddcd; --accent: #d6a62e; --accent-ink: #231b06; --gold: #b8860b;
          --gold-ink: #231b06; --err: #b3261e; }
        html, body { background: #faf9f7 !important; }
        body { color: var(--ink) !important; }
        .card { background: #ffffff !important; border-color: #e4ddcd !important;
          box-shadow: 0 1px 3px rgba(40, 30, 10, .08) !important; }
        .chip { background: rgba(214, 166, 46, .16) !important; border-color: rgba(184, 134, 11, .45) !important;
          color: var(--ink) !important; }
        a:not(.addr) { color: #8a6410 !important; }
    """.trimIndent()

    /** Whether a finished page is the coordinator's own (its scheme and host, any path), the only place the theme
     *  goes: a Mac-hosted board page is never re-skinned, whatever ids it carries (iteration 2 review). */
    fun appliesTo(url: String?, coordinatorOrigin: String): Boolean {
        val u = url ?: return false
        val o = coordinatorOrigin.trimEnd('/').lowercase(java.util.Locale.ROOT)
        val l = u.lowercase(java.util.Locale.ROOT)
        return l == o || l.startsWith("$o/") || l.startsWith("$o?") || l.startsWith("$o#")
    }

    /**
     * The script the WebView runs once the page has loaded. It adds the stylesheet only on the sign-in step, and only
     * once (a second run replaces the same style element rather than adding another).
     */
    val script: String = """
        (function () {
          if (!document.getElementById('step-email')) return 'not-sign-in';
          var s = document.getElementById('kosmos-android-light');
          if (!s) { s = document.createElement('style'); s.id = 'kosmos-android-light'; document.head.appendChild(s); }
          s.textContent = ${jsString(css)};
          return 'applied';
        })();
    """.trimIndent()

    /** A Kotlin string as a JavaScript string literal (quotes, backslashes and newlines escaped). */
    private fun jsString(text: String): String {
        val escaped = text.replace("\\", "\\\\").replace("'", "\\'").replace("\n", "\\n").replace("\r", "")
        return "'$escaped'"
    }
}
