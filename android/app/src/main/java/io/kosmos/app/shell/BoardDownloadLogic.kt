package io.kosmos.app.shell

import io.kosmos.app.board.ChatFiles
import java.net.URI
import java.net.URLDecoder
import java.util.Locale

/**
 * kosmos#10666: a download a board page starts inside the app (a file in an agent's Files, a project file, a folder as
 * a zip, an export, a chat attachment, diagnostics). The WebView hands such a download to its DownloadListener and
 * does nothing with it itself, so without this a tap did nothing. The app fetches the file through the same session
 * and the same limits as a native chat file (ChatFileFetch: https only, no redirects, the size cap, an attachment
 * answer that is not a web page, never the gate's sign-in page) and hands it to an app on the phone.
 *
 * Plain JVM (no Android types), so BoardDownloadLogicTest runs it.
 */
object BoardDownload {

    /**
     * The board's download routes, every route server.js keys downloads for (DL_KEY_ROUTES), so a link the board itself
     * makes into a download is the only kind fetched here. BoardDownloadLogicTest reads server.js and fails when it lists
     * one this does not.
     */
    val routes: List<Regex> = listOf(
        Regex("""^/api/agent/[^/]+/files/(?:download|download-folder)$"""),
        Regex("""^/api/project/[^/]+/file-download$"""),
        Regex("""^/api/agent/[^/]+/export$"""),
        Regex("""^/api/attachment/[0-9a-f]{24}$"""),
        Regex("""^/api/diagnostics$"""),
        // kosmos#10088, on main and not yet on android-shell-8046: the whole-account export zip.
        Regex("""^/api/export/download$"""),
    )

    /** Where a download goes: the computer's [origin] (https, its host lowercased, a port only when not 443) and the
     *  [path] with its query, ready for Board.macRequest. */
    data class Target(val origin: String, val path: String)

    /** The line said when a download is not one this app fetches (another site's link, a page script's blob). */
    const val notHereLine = "This download can't be opened in the app."
    /** The line said when a download starts. */
    const val startedLine = "Downloading..."
    /** The line said when it could not be downloaded. */
    const val failedLine = "That file could not be downloaded."

    /** What a failed download says: the phone having no app for it is said as it is; any other failure is [failedLine]
     *  (the chat's own line asks for a tap on its card, which a board download has none of). */
    fun failedSaid(note: String?): String = if (note == ChatFiles.noAppLine) ChatFiles.noAppLine else failedLine

    /**
     * The download at [url] as a [Target], or null when the app does not fetch it: not https, not on the same computer
     * as the page the WebView shows ([pageUrl]), not one of the board's [routes], a `?check=1` look, or an address
     * with user info. The page's download key (`bdl`, kosmos#8790) is dropped: the request carries the session itself,
     * and server.js never takes a key beside a session.
     */
    fun target(url: String, pageUrl: String?): Target? {
        val u = parse(url) ?: return null
        val page = pageUrl?.let(::parse) ?: return null
        val origin = originOf(u) ?: return null
        if (originOf(page) != origin) return null
        val path = u.rawPath ?: return null
        if (!ChatFiles.isBoardPath(path) || routes.none { it.matches(path) }) return null
        val params = (u.rawQuery ?: "").split('&').filter { it.isNotEmpty() }
        if (params.any { it == "check=1" }) return null
        val kept = params.filterNot { it == "bdl" || it.startsWith("bdl=") }
        return Target(origin, path + if (kept.isEmpty()) "" else "?" + kept.joinToString("&"))
    }

    /**
     * The name the file is saved under, before ChatFiles.savedName cleans it: the answer's Content-Disposition
     * (`filename*=UTF-8''...` first, then `filename="..."`), else the link's `name=` (its last part), else the
     * address's last part, else "download".
     */
    fun name(url: String, disposition: String?): String {
        val d = disposition.orEmpty()
        Regex("""filename\*\s*=\s*(?i:utf-8)''([^;]+)""").find(d)?.groupValues?.get(1)?.trim()?.let(::decode)
            ?.let(::lastPart)?.takeIf { it.isNotBlank() }?.let { return it }
        Regex("""filename\s*=\s*"([^"]*)"""").find(d)?.groupValues?.get(1)?.let(::lastPart)
            ?.takeIf { it.isNotBlank() }?.let { return it }
        val u = parse(url)
        val q = (u?.rawQuery ?: "").split('&').firstOrNull { it.startsWith("name=") }?.removePrefix("name=")?.let(::decode)
        q?.let(::lastPart)?.takeIf { it.isNotBlank() }?.let { return it }
        return u?.rawPath?.let { lastPart(decode(it)) }?.takeIf { it.isNotBlank() } ?: "download"
    }

    private fun parse(s: String): URI? = try {
        URI(s).takeIf { it.scheme.equals("https", ignoreCase = true) && it.rawUserInfo == null && !it.host.isNullOrEmpty() }
    } catch (_: Exception) { null }

    private fun originOf(u: URI): String? {
        val host = u.host?.lowercase(Locale.ROOT) ?: return null
        return "https://" + host + if (u.port == -1 || u.port == 443) "" else ":" + u.port
    }

    /** Percent-decoding that leaves a literal '+' a plus (URLDecoder alone reads it as a space). */
    private fun decode(s: String): String = try { URLDecoder.decode(s.replace("+", "%2B"), "UTF-8") } catch (_: Exception) { s }

    private fun lastPart(s: String): String = s.substringAfterLast('/').substringAfterLast('\\')
}
