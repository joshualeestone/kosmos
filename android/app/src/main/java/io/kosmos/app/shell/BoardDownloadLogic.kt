package io.kosmos.app.shell

import io.kosmos.app.board.Agents
import io.kosmos.app.board.ChatFiles
import java.net.URI
import java.net.URLDecoder
import java.util.Locale

/**
 * kosmos#10666: a download a board page starts inside the app (a file in an agent's Files, a project file, a folder as
 * a zip, an export, a chat attachment, diagnostics). The WebView hands such a download to its DownloadListener and
 * does nothing with it itself, so without this a tap did nothing. The app fetches the file through ChatFileFetch,
 * as a native chat file is, and hands it to an app on the phone.
 *
 * Plain JVM (no Android types), so BoardDownloadLogicTest runs it.
 */
object BoardDownload {

    /**
     * The board's download routes: every route server.js keys downloads for (DL_KEY_ROUTES) except [notFetched], so a
     * link the board itself makes into a download is the only kind fetched here. BoardDownloadLogicTest reads server.js
     * and fails unless the two lists together are exactly its list.
     */
    val routes: List<Regex> = listOf(
        Regex("""^/api/agent/[^/]+/files/(?:download|download-folder)$"""),
        Regex("""^/api/project/[^/]+/file-download$"""),
        Regex("""^/api/agent/[^/]+/export$"""),
        Regex("""^/api/attachment/[0-9a-f]{24}$"""),
        Regex("""^/api/diagnostics$"""),
    )

    /**
     * Download routes server.js keys that the app does not fetch, so a link to one says [notHereLine].
     * The whole-account export (kosmos#10088): the WebView's own request starts it on the computer before the app sees
     * the download, and the server refuses a second one while that runs (429), so the app's fetch would fail; the zip
     * is also usually past the phone's file size limit. Download it on the computer.
     */
    val notFetched: List<Regex> = listOf(
        Regex("""^/api/export/download$"""),
    )

    /** Where a download goes: the computer's [origin] (https, its host lowercased, a port only when not 443) and the
     *  [path] with its query, ready for Board.macRequest. */
    data class Target(val origin: String, val path: String)

    /** The line said when a download is not one this app fetches (another site's link, a page script's blob, a page on
     *  the coordinator, the whole-account export in [notFetched]). */
    const val notHereLine = "This download can't be opened in the app."
    /** The line said when a download starts. */
    const val startedLine = "Downloading..."
    /** The line said for a tap while one is still on its way (one at a time). */
    const val busyLine = "Still downloading the last file."
    /** The line said when it could not be downloaded. */
    const val failedLine = "That file could not be downloaded."
    /** The file arrived and the app was on screen, but it could not be handed to another app. */
    const val notOpenedLine = "The file downloaded but could not be opened."
    /** The file arrived while the app was not on screen, so it was not opened: Android refuses that from the background. */
    const val backgroundLine = "The file was not opened because Kosmos was in the background. Tap the download again."
    /** The line said for a file the phone does not open here (ChatFiles.opensHere: a web page or markup file, an
     *  installer or certificate, a type the phone does not know). */
    const val notOnPhoneLine = "This kind of file can't be opened on the phone. Download it on the computer."
    /** The line said for a file over the phone's cap (ChatFiles.maxFileBytes). */
    const val tooBigLine = "This file is too big to open on the phone. Download it on the computer."

    /** A download as the app takes it: the [name] it is saved under, and why the phone does not take it ([refusal],
     *  null when it does). */
    data class Prepared(val name: String, val refusal: String?)

    /** What start() asks of the WebView's onDownloadStart before any fetch: the saved name (ChatFiles.savedName of
     *  [name]) and [refusal] asked of that saved name, never of the raw one. [contentLength] is -1 when unknown. */
    fun prepare(url: String, disposition: String?, mimetype: String?, contentLength: Long, lookup: ChatFiles.MimeLookup): Prepared {
        val type = mimetype.orEmpty()
        val saved = ChatFiles.savedName(name(url, disposition), type, lookup)
        return Prepared(saved, refusal(saved, type, contentLength.takeIf { it >= 0 }, lookup))
    }

    /**
     * Why the phone does not take a download named [name] of [type] ([size] bytes when the answer said, else null;
     * [lookup] is the phone's own MIME map), or
     * null when it does: the chat's own rule for a file it hands to another app (ChatFiles.opensHere), so a board
     * download is never handed over where a chat file would not be. Asked before the fetch, of the saved name.
     */
    fun refusal(name: String, type: String, size: Long?, lookup: ChatFiles.MimeLookup): String? {
        if (size != null && size > ChatFiles.maxFileBytes) return tooBigLine
        val a = ChatFiles.Attachment(id = "board-download", name = name, type = type, size = size, kind = "file", url = "")
        return if (ChatFiles.opensHere(a, lookup)) null else notOnPhoneLine
    }

    /** What a failed download says: the phone having no app for it is said as it is; a file that was [fetched] says
     *  [backgroundLine] when the app was not [onScreen], else [notOpenedLine]; a file never fetched is [failedLine]
     *  (the chat's own line asks for a tap on its card, which a board download has none of). */
    fun failedSaid(note: String?, fetched: Boolean = false, onScreen: Boolean = true): String = when {
        note == ChatFiles.noAppLine -> ChatFiles.noAppLine
        fetched && !onScreen -> backgroundLine
        fetched -> notOpenedLine
        else -> failedLine
    }

    /**
     * The download at [url] as a [Target], or null when the app does not fetch it: not https, the page the WebView
     * shows ([pageUrl]) not on a computer (Agents.macOrigin: a host under the relay domain, never the coordinator
     * [coordinatorHost]), the download not on that same computer, not one of the board's [routes], a `?check=1` look
     * (its name and value read decoded), or an address with user info. The page's download key (`bdl`, kosmos#8790) is dropped: the request carries the session itself,
     * and server.js never takes a key beside a session.
     */
    fun target(url: String, pageUrl: String?, coordinatorHost: String): Target? {
        val u = parse(url) ?: return null
        val mac = Agents.macOrigin(pageUrl, coordinatorHost)?.trimEnd('/') ?: return null
        val origin = originOf(u) ?: return null
        if (origin != mac) return null
        val path = u.rawPath ?: return null
        // No percent-escape in the path: the board's own download links never carry one (agent and project names are
        // plain), and an escaped dot or slash would match a route here as something else.
        if (path.contains('%') || !ChatFiles.isBoardPath(path) || routes.none { it.matches(path) }) return null
        val params = (u.rawQuery ?: "").split('&').filter { it.isNotEmpty() }
        // Names and values are read decoded, as the server reads them (URLSearchParams).
        fun key(p: String) = decodeQuery(p.substringBefore('='))
        if (params.any { key(it) == "check" && decodeQuery(it.substringAfter('=', "")) == "1" }) return null
        val kept = params.filterNot { key(it) == "bdl" }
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
        // The page writes this query as URLSearchParams does (a space as +), and encodeURIComponent writes a + as %2B,
        // so a + here is a space.
        val q = (u?.rawQuery ?: "").split('&').firstOrNull { it.startsWith("name=") }?.removePrefix("name=")?.let(::decodeQuery)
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

    private fun decodeQuery(s: String): String = try { URLDecoder.decode(s, "UTF-8") } catch (_: Exception) { s }

    /** Percent-decoding that leaves a literal '+' a plus (URLDecoder alone reads it as a space). */
    private fun decode(s: String): String = try { URLDecoder.decode(s.replace("+", "%2B"), "UTF-8") } catch (_: Exception) { s }

    private fun lastPart(s: String): String = s.substringAfterLast('/').substringAfterLast('\\')
}
