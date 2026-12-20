package io.kosmos.app.board

/**
 * kosmos#11478: `/giphy <words>` in the Android composers, as the desktop's (kosmos#10648, web/index.html gifIntercept and
 * gifPreviewOpen). Pressing Send on the command posts nothing: it opens a preview above the box that only this phone
 * shows, with one GIF and Send, Shuffle and Cancel. Send copies the GIF into the conversation's attachments
 * (POST /api/<agent|project>/<name>/gif) and sends it as an ordinary message carrying that file; Shuffle asks for the next
 * result for the same words; Cancel throws the preview away.
 *
 * Search and the picture go through the board (engine/gifs.js), so the phone never contacts GIPHY. Every sentence here is
 * the desktop's own, so the two say the same thing for the same case. Every decision is here (unit-tested, GifsTest);
 * GifPreviewer runs them and the screens only draw.
 */
object Gifs {
    /** engine/gifs.js MAX_QUERY_CHARS: longer words are refused before the box is cleared. */
    const val maxWords = 50

    /** engine/gifs.js MAX_OFFSET: Shuffle starts again from the first result past it. */
    const val maxOffset = 49

    /** The board's own cap on a GIF it fetches (engine/unfurl.js IMAGE_MAX). */
    const val pictureMaxBytes = 5 * 1024 * 1024

    /** 60 s, as a message's send: the copy is a fetch from GIPHY's media host by the Mac, then a write. */
    const val sendTimeoutMs = 60_000

    const val onlyYou = "Only you can see this"
    const val attribution = "Powered by GIPHY"
    const val noWords = "Type some words after /giphy, like /giphy high five."
    const val tooManyWords = "Keep the words after /giphy to $maxWords characters or fewer."
    const val looking = "Looking for a GIF…"
    const val sending = "Sending…"
    const val sendingWait = "Sending, one moment."
    const val stillSending = "Still sending. Press Send again in a moment."
    const val didNotLoad = "That GIF did not load. Shuffle for another, or Cancel."
    const val searchFailed = "Could not search for a GIF. Try again in a moment."
    const val sendFailed = "Could not send that GIF. Try again."
    /** Android's own line, not the desktop's: the desktop's room composer returns without a word while a post is out
     *  (PJ_POSTING). The preview's Send already refuses then (roomRefusal), so this only guards a direct submit. */
    const val roomBusy = "A post is still on its way, so the GIF was not posted."

    fun showing(words: String) = "Showing a GIF for \"$words\". Send, Shuffle or Cancel."
    fun noneFound(words: String) = "No GIF found for \"$words\". Cancel and try other words."
    fun noMore(words: String, haveOne: Boolean) = "No more GIFs for \"$words\"." +
        (if (haveOne) " You can still send this one, or Shuffle to start again from the first." else " Shuffle starts again from the first.")
    /** A GIF that did not go: the line, then how to send one again (the desktop's verdict: its copy is not left in the
     *  box to send again). */
    fun againLine(line: String): String = line.trimEnd().let { if (it.endsWith('.') || it.endsWith('?') || it.endsWith('!')) it else "$it." } +
        " To send a GIF again, type /giphy again."
    fun previewLabel(words: String) = "GIF preview for $words, only you can see this"

    // MARK: the command

    private const val word = "/giphy"

    /**
     * The command as the board reads it (engine/gifs.js parseCommand): the words after it, folded as the board folds
     * them (possibly ""), or null when [text] is not the command. Only the exact word, first in the text (spaces around
     * it ignored), any case; "/giphys" is ordinary text. No regex: Android's ICU engine reads some flags differently
     * from the JVM's (Chat.isSpace says why).
     */
    fun command(text: String): String? {
        val t = Chat.sameWords(text)
        if (!t.regionMatches(0, word, 0, word.length, ignoreCase = true)) return null
        if (t.length == word.length) return ""
        if (t[word.length] != ' ') return null
        return t.substring(word.length + 1)
    }

    /** What a Send of [text] does: not the command (send it as words), a line said above the box with the box kept as
     *  typed (no words, too many words), or open the preview for these words. */
    sealed interface Typed {
        data object Words : Typed
        data class Line(val text: String) : Typed
        data class Open(val words: String) : Typed
    }

    fun typed(text: String): Typed {
        val words = command(text) ?: return Typed.Words
        if (words.isEmpty()) return Typed.Line(noWords)
        // Words the search would refuse keep the box as it is, so a long message that starts with /giphy is never lost.
        // The board counts UTF-16 units (JS length), as Kotlin's.
        if (words.length > maxWords) return Typed.Line(tooManyWords)
        return Typed.Open(words)
    }

    // MARK: the board's routes

    enum class Scope(val path: String) { AGENT("agent"), PROJECT("project") }

    fun searchRequest(mac: String, cookie: String?, words: String, offset: Int): BoardRequest? {
        if (words.isEmpty() || words.length > maxWords || offset !in 0..maxOffset) return null
        return Board.macRequest(mac, "POST", "api/gifs/search", cookie, mapOf("q" to words, "offset" to offset))
    }

    private const val imagePath = "/api/gifs/image?url="

    /** The picture, from the board's own address as the search named it; null for any other address. */
    fun pictureRequest(mac: String, cookie: String?, src: String): BoardRequest? {
        if (!src.startsWith(imagePath) || src.length > 2_000 || src.length == imagePath.length) return null
        // Only the one query the board wrote (an encoded url): nothing that could leave the route or add to it.
        if (src.any { it == '#' || it == '&' || it == '\\' || it.isWhitespace() || it.code < 0x20 }) return null
        return Board.macRequest(mac, "GET", src.removePrefix("/"), cookie, accept = "image/gif")
    }

    /** Send's copy into [owner]'s attachments: null for a name the app refuses or a send address the board would not take. */
    fun copyRequest(mac: String, cookie: String?, scope: Scope, owner: String, sendUrl: String, words: String,
                    user: String = ""): BoardRequest? {
        val named = when (scope) { Scope.AGENT -> Agents.isAgentSession(owner); Scope.PROJECT -> Rooms.isProjectId(owner) }
        if (!named || !sendUrl.startsWith("https://") || sendUrl.length > 500) return null
        val request = Board.macRequest(mac, "POST", "api/${scope.path}/$owner/gif", cookie, mapOf("url" to sendUrl, "words" to words, "user" to userOf(user)))
            ?: return null
        return request.copy(timeoutMs = sendTimeoutMs)
    }

    // MARK: the board's answers

    /** One result: what the preview draws from ([previewSrc], the board's own address) and what Send hands back
     *  ([sendUrl], which the board checks again). */
    data class Gif(val id: String, val title: String, val previewSrc: String, val width: Int, val height: Int, val sendUrl: String,
                   val user: String = "")

    /** GIPHY's creator name as the board keeps it (engine/gifs.js userOf): a letter or digit, then up to 49 letters,
     *  digits, "_" or "-", with no "__" or "-_"; anything else is no name. */
    fun userOf(v: Any?): String {
        val s = v as? String ?: return ""
        val ok = s.length in 1..50 && s[0].isAsciiLetterOrDigit() && s.all { it.isAsciiLetterOrDigit() || it == '_' || it == '-' } &&
            !s.contains("__") && !s.contains("-_")
        return if (ok) s else ""
    }

    private fun Char.isAsciiLetterOrDigit() = this in 'a'..'z' || this in 'A'..'Z' || this in '0'..'9'

    /**
     * Why an agent's chat did not take a GIF at the Send tap, or null when it did ([queued]: ChatPoller.queue made its
     * bubble). A choice press in the air clears in a moment, so it says to press again (the desktop's line for it); a
     * chat whose poller has ended (an account change) or that refused the message cannot take it, so it says so.
     */
    fun chatRefusal(alive: Boolean, queued: Boolean, pressing: Boolean): String? = when {
        queued -> null
        alive && pressing -> stillSending
        else -> sendFailed
    }

    /**
     * Why a project room did not take a GIF at the Send tap, or null when it does. The typed post's own gate
     * (Rooms.canPost): one post at a time, and only into a room that was read. A post in the air clears in a moment.
     */
    fun roomRefusal(alive: Boolean, sending: Boolean, read: Boolean): String? = when {
        !alive || !read -> sendFailed
        sending -> stillSending
        else -> null
    }

    /** The creator credit drawn under the picture, as the desktop's "by <user>"; null when GIPHY names nobody. */
    fun byLine(gif: Gif): String? = gif.user.takeIf { it.isNotEmpty() }?.let { "by $it" }

    sealed interface Found {
        data class Shown(val gif: Gif) : Found
        data object None : Found
        data class Refused(val line: String) : Found
    }

    /** The board's refusal words, said as the desktop says them ("Could not search: <why>."). */
    private fun why(body: Map<String, Any?>?): String? =
        (body?.get("because") as? String ?: body?.get("error") as? String)?.trim()?.takeIf { it.isNotEmpty() }?.take(300)

    private fun side(v: Any?): Int? = (v as? Number)?.toDouble()?.takeIf { it > 0 && it <= 4096 && it == Math.floor(it) }?.toInt()

    fun searchAnswer(status: Int, body: Map<String, Any?>?): Found {
        if (status !in 200..299 || body?.get("ok") != true) return why(body)?.let { Found.Refused("Could not search: $it.") }
            ?: Found.Refused(searchFailed)
        val g = body["gif"] as? Map<*, *> ?: return Found.None
        val id = g["id"] as? String
        val preview = g["preview"] as? Map<*, *>
        val send = g["send"] as? Map<*, *>
        val src = preview?.get("src") as? String
        val sendUrl = send?.get("url") as? String
        val width = side(preview?.get("width"))
        val height = side(preview?.get("height"))
        // A result the phone could not draw or send is treated as none, as the board treats one it could not read.
        if (id.isNullOrEmpty() || src == null || sendUrl == null || width == null || height == null) return Found.None
        if (!src.startsWith(imagePath)) return Found.None
        val title = (g["title"] as? String).orEmpty().filter { it.code >= 0x20 && it.code != 0x7f }.take(120)
        return Found.Shown(Gif(id, title, src, width, height, sendUrl, userOf(g["user"])))
    }

    sealed interface Copied {
        data class Kept(val attachment: String, val text: String) : Copied
        data class Refused(val line: String) : Copied
    }

    fun copyAnswer(status: Int, body: Map<String, Any?>?): Copied {
        val attachment = (body?.get("attachment") as? Map<*, *>)?.get("id") as? String
        val text = body?.get("text") as? String
        if (status in 200..299 && body?.get("ok") == true && !attachment.isNullOrEmpty() && !text.isNullOrBlank()) {
            return Copied.Kept(attachment, text)
        }
        return why(body)?.let { Copied.Refused("Could not send: $it.") } ?: Copied.Refused(sendFailed)
    }

    /** A picture the board answered: GIF bytes only (the board sends nothing else from this route). */
    fun pictureOk(status: Int, contentType: String?, bytes: ByteArray?): Boolean {
        if (status !in 200..299 || bytes == null || bytes.size < 6) return false
        if (contentType?.substringBefore(';')?.trim()?.equals("image/gif", ignoreCase = true) != true) return false
        val head = String(bytes, 0, 6, Charsets.ISO_8859_1)
        return head == "GIF87a" || head == "GIF89a"
    }

    // MARK: the preview

    /**
     * One open preview. [offset] is the result shown (or asked for); -1 once the results ran out, so Shuffle starts again
     * from the first. [loaded] once the picture is drawn: Send is never offered for a GIF the person has not seen.
     * [empty] when the words found nothing at all, so Shuffle would only ask the same empty question again. [copied] is
     * a copy Send already made (pressed again after "Still sending"), sent rather than copied twice.
     */
    data class Preview(
        val words: String,
        val offset: Int = 0,
        val gif: Gif? = null,
        val loaded: Boolean = false,
        val failed: Boolean = false,
        val busy: Boolean = true,
        val sending: Boolean = false,
        val empty: Boolean = false,
        val shown: Boolean = false,
        val line: String = looking,
        val copied: Copied.Kept? = null,
    ) {
        val sendOn: Boolean get() = !busy && gif != null && loaded
        val shuffleOn: Boolean get() = !busy && !empty
    }

    /** The result Shuffle asks for: the next one; past the last one the board serves, or when nothing has been shown yet,
     *  the first again. A result whose picture failed is passed over, never asked for again. */
    fun shuffleOffset(p: Preview): Int =
        if (p.gif == null && !p.failed) maxOf(p.offset, 0) else if (p.offset + 1 > maxOffset) 0 else p.offset + 1

    fun asking(p: Preview): Preview = p.copy(busy = true, line = looking)

    fun answered(p: Preview, offset: Int, found: Found): Preview = when (found) {
        is Found.Refused -> p.copy(busy = false, line = found.line)
        Found.None -> {
            val nothingYet = offset == 0 && !p.shown
            p.copy(
                busy = false,
                empty = p.empty || nothingYet,
                offset = if (offset != 0) -1 else p.offset,
                line = if (nothingYet) noneFound(p.words) else noMore(p.words, p.gif != null),
            )
        }
        is Found.Shown -> p.copy(
            busy = false, gif = found.gif, offset = offset, failed = false, copied = null, shown = true, loaded = false,
            line = showing(p.words),
        )
    }

    /** The picture for [gif] arrived (or did not). An answer for a GIF no longer shown changes nothing. */
    fun pictured(p: Preview, gif: Gif, ok: Boolean): Preview {
        if (p.gif != gif) return p
        return if (ok) p.copy(loaded = true) else p.copy(gif = null, failed = true, loaded = false, line = didNotLoad)
    }
}
