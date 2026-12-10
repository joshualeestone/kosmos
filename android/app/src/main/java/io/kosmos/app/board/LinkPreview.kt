package io.kosmos.app.board

import java.util.Locale

/**
 * kosmos#8046 (audit item 1): a link's preview under a chat message or a room post, ported from the iPhone's
 * kosmos#7864 on origin/main (ios/Kosmos/BoardLogic.swift LinkPreview, parseLinkPreview, linkPreviewSpoken,
 * linkPreviewSiteLine; BoardClient.swift loadPreviewImage and its store). The Mac attaches it to a row (server.js
 * withPreviews): the page's site, title and words, and its picture as the Mac's own /api/unfurl/image path, so the phone
 * never talks to the site. Pure, so the JVM tests pin every decision; LinkPreviewCard only draws and
 * LinkPreviewPictures only fetches.
 */
object LinkPreview {

    data class Preview(
        val url: String,
        val site: String,
        val title: String,
        val description: String?,
        /** The Mac's own picture path (always [imagePrefix]...), or null. */
        val image: String?,
    )

    const val imagePrefix = "/api/unfurl/image?url="

    private val HTTP = Regex("^https?://")   // case-sensitive, as the iPhone's
    private val AUTHORITY = Regex("^[A-Za-z][A-Za-z0-9+.-]*://([^/?#]*)")
    /** RFC 3986's unreserved and reserved characters, % for an escape, and | (the board's WHATWG-normalised addresses
     *  leave it as typed, so `?tags=a|b` would otherwise lose its card; iteration 4 review). */
    private val URL_CHARS: Set<Char> =
        (('A'..'Z') + ('a'..'z') + ('0'..'9') + "-._~:/?#[]@!$&'()*+,;=%|".toList()).toSet()

    /** parseLinkPreview: an http(s) address with a host; at least a title, words or a picture; the title falls back to
     *  the address and the site to its host (with its port); the words capped as the iPhone caps them. */
    fun parse(raw: Any?): Preview? {
        val o = raw as? Map<*, *> ?: return null
        val s = o["url"] as? String ?: return null
        if (!HTTP.containsMatchIn(s)) return null   // case-sensitive, as the iPhone's
        // Only characters an address may carry: a backslash, a space, a quote or a control character is no card. Swift's
        // URL(string:) refuses such an address, and a browser may read it differently from hostOf (a backslash is a
        // slash to Chrome), so a card could name one site and open another.
        if (!s.all { it in URL_CHARS }) return null
        val host = hostOf(s) ?: return null
        fun words(key: String, cap: Int): String? {
            val w = (o[key] as? String)?.trim() ?: return null
            if (w.isEmpty()) return null
            return capped(w, cap)
        }
        val title = words("title", 300)
        val description = words("description", 500)
        val image = (o["image"] as? String)?.takeIf { isImagePath(it) }
        if (title == null && description == null && image == null) return null
        return Preview(url = s, site = words("site", 120) ?: host, title = title ?: s, description = description, image = image)
    }

    /** At most [cap] code points, never cutting a surrogate pair. (Swift's prefix counts characters, which can join
     *  several code points, such as a family emoji; a cap here may cut such a sequence where Swift would not.) */
    internal fun capped(s: String, cap: Int): String {
        if (s.codePointCount(0, s.length) <= cap) return s
        return s.substring(0, s.offsetByCodePoints(0, cap))
    }

    /**
     * linkHost: an address's own host, with its port when it has one; null when there is no host. Read off the address
     * itself rather than java.net.URI, which refuses hosts Swift's URL accepts (an underscore, say) and would lose the
     * card the iPhone draws. User info is dropped, an IPv6 host loses its brackets as Swift's host does, and an empty
     * port is no port; a port is read as a number (`:0080` is `:80`, as Swift's Int port). Whitespace in the host part
     * is no host (whitespace later in the address does not matter here).
     */
    fun hostOf(url: String): String? {
        val m = AUTHORITY.find(url) ?: return null
        if (m.groupValues[1].any { it.isWhitespace() }) return null
        val authority = m.groupValues[1].substringAfterLast('@')
        val host: String
        var port: String? = null
        if (authority.startsWith("[")) {
            val end = authority.indexOf(']')
            if (end < 0) return null
            host = authority.substring(1, end)
            port = authority.substring(end + 1).removePrefix(":").takeIf { it.isNotEmpty() }
        } else {
            host = authority.substringBefore(':')
            if (':' in authority) port = authority.substringAfter(':').takeIf { it.isNotEmpty() }
        }
        if (host.isEmpty()) return null
        if (port != null && !port.all { it.isDigit() }) return null
        val n = port?.toIntOrNull()
        if (port != null && n == null) return null
        return if (n != null) "$host:$n" else host
    }

    /** linkPreviewSiteLine: the page's site name, and the real host after it when the two differ (case and www. aside). */
    fun siteLine(p: Preview): String {
        val host = hostOf(p.url) ?: p.url
        fun key(s: String) = s.lowercase(Locale.ROOT).removePrefix("www.")
        return if (key(p.site) == key(host)) p.site else p.site + " · " + host
    }

    /**
     * Whether the newest message's card (the row Chat.newestRow picks) has its picture, part of ChatScreen's follow key:
     * the picture lands after its row and makes the card taller, which follows down like any row growing in place when
     * the reader was at the end.
     */
    fun newestPictureKept(newest: Preview?, kept: Map<String, *>): Boolean = newest?.image?.let { kept.containsKey(it) } == true

    /** linkPreviewSpoken: "Link: title, host" (the address's own host, never the page's site name, which a page can make
     *  up), then the page's words, cut at 160 with an ellipsis. */
    fun spoken(p: Preview): String {
        val host = hostOf(p.url) ?: p.url
        val head = if (p.title == host) "Link: " + p.title else "Link: " + p.title + ", " + host
        val words = p.description ?: return head
        return head + ". " + (if (words.codePointCount(0, words.length) > 160) capped(words, 160) + "…" else words)
    }

    /** The picture's request: a GET through the chat's or room's own session, only for the unfurl route on an https Mac
     *  (ChatFiles.attachmentRequest's rules for the session cookie). Null also with no session yet, which is worth asking
     *  again later ([noSessionYet]); the other nulls never change. */
    /** The Mac's picture route with one address after it, as server.js writes it (encodeURIComponent, which leaves
     *  only letters, digits, %, and - _ . ! ~ * ' ( ) as they are). ".." is allowed there: a dot pair inside the
     *  encoded address (photo..large.jpg) is part of a query, which no path resolution touches (iteration 2 review). */
    fun isImagePath(path: String): Boolean {
        if (!path.startsWith(imagePrefix)) return false
        val v = path.removePrefix(imagePrefix)
        return v.isNotEmpty() && v.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it in "%-_.!~*'()" }
    }

    fun imageRequest(mac: String, path: String, cookie: String?): BoardRequest? {
        if (!mac.lowercase(Locale.ROOT).startsWith("https://")) return null
        if (!isImagePath(path)) return null
        return Board.macRequest(mac, "GET", path.removePrefix("/"), cookie, accept = "image/*")
    }

    /** Whether a null [imageRequest] was only for want of a session (a cookie not read yet): asked again later, as the
     *  iPhone asks again when its request cannot be made. */
    fun noSessionYet(mac: String, path: String, cookie: String?): Boolean =
        cookie.isNullOrEmpty() && mac.lowercase(Locale.ROOT).startsWith("https://") && isImagePath(path)

    /** The longest side a picture is decoded at (the card's width at a phone's highest density). */
    const val pictureMaxSidePx = 900

    /** The BitmapFactory sample for a picture: the largest power of two that still leaves the longer side at least
     *  [pictureMaxSidePx] (counted as BitmapFactory rounds, up), so the decode is never smaller than the card needs;
     *  [fitted] then brings it down to exactly that, as the iPhone's thumbnail decode does. */
    fun sampleSize(width: Int, height: Int): Int {
        if (width <= 0 || height <= 0) return 1
        val long = maxOf(width, height)
        var size = 1
        while ((long + size * 2 - 1) / (size * 2) >= pictureMaxSidePx) size *= 2
        return size
    }

    /** A decoded picture's size with its longer side at most [pictureMaxSidePx], keeping its shape (as is when it
     *  already fits). */
    fun fitted(width: Int, height: Int): Pair<Int, Int> {
        val long = maxOf(width, height)
        if (long <= pictureMaxSidePx || width <= 0 || height <= 0) return width to height
        val k = pictureMaxSidePx.toDouble() / long
        return maxOf(1, Math.round(width * k).toInt()) to maxOf(1, Math.round(height * k).toInt())
    }

    /** What a picture answer comes to (BoardClient.loadPreviewImage): a picture to decode; [RETRY], asked again when the
     *  card is drawn again (no answer, a server error, or an answer that is not a picture); [SETTLED], not asked again
     *  until the pictures are dropped (a 404 or other refusal, an answer over the cap, a picture with no bytes or one
     *  that will not decode). */
    enum class Answer { TAKE, RETRY, SETTLED }

    fun pictureAnswer(status: Int, contentType: String?, bytes: ByteArray?, oversize: Boolean): Answer {
        val ok = status in 200..299
        val image = (contentType ?: "").lowercase(Locale.ROOT).startsWith("image/")
        return when {
            ok && oversize -> Answer.SETTLED
            ok && image -> if (bytes != null && bytes.isNotEmpty()) Answer.TAKE else Answer.SETTLED   // as a picture that will not decode
            status == 0 || status >= 500 || ok -> Answer.RETRY
            else -> Answer.SETTLED
        }
    }

    /** Whether a trim-memory level drops the pictures (DropPicturesOnLowMemory): RUNNING_LOW (10) and RUNNING_CRITICAL
     *  (15) while in front, on the Androids that still send them, and BACKGROUND (40) or more; never UI_HIDDEN (20) alone
     *  or RUNNING_MODERATE (5). From Android 14 only UI_HIDDEN and BACKGROUND are sent. */
    fun dropsOnTrim(level: Int): Boolean = level == 10 || level == 15 || level >= 40

    /** How a picture is turned upright from its EXIF orientation (1 to 8): [degrees] clockwise after mirroring it
     *  left-right when [mirror]. The iPhone's decoder applies the orientation itself (kCGImageSourceCreateThumbnailWithTransform);
     *  Android's BitmapFactory does not, so a phone photo would otherwise be drawn on its side. Unknown values: as is. */
    data class Turn(val degrees: Float, val mirror: Boolean)

    fun turnFor(orientation: Int): Turn = when (orientation) {
        2 -> Turn(0f, true)
        3 -> Turn(180f, false)
        4 -> Turn(180f, true)
        5 -> Turn(270f, true)   // transpose: mirrored, then a quarter turn back (mirror first, so 5 and 7 swap angles)
        6 -> Turn(90f, false)
        7 -> Turn(90f, true)    // transverse
        8 -> Turn(270f, false)
        else -> Turn(0f, false)
    }

    /** How many pictures are fetched and decoded at once per store: a fast scroll past many cards cannot hold many
     *  answers of up to [pictureMaxBytes] at the same time. */
    const val picturesAtOnce = 3

    /** The most bytes a picture answer is read to (a page's picture is often a large JPEG; past this it is not drawn). */
    const val pictureMaxBytes = 8 * 1024 * 1024

    /**
     * The pictures kept for the cards on screen (BoardClient previewImages): the newest [cap] kept, each asked for once
     * until it is dropped, all dropped on a memory warning or when the chat or room closes. [generation] moves with a
     * drop, so a picture already on its way when the pictures went is not kept after it. Immutable: each step returns
     * the next store. [T] is the decoded picture (a Bitmap on the phone, anything in a test).
     */
    data class Pictures<T>(
        val kept: Map<String, T> = emptyMap(),
        val asked: Set<String> = emptySet(),
        val order: List<String> = emptyList(),
        val generation: Int = 0,
        /** How many cards on screen show each picture: a shown picture is never pushed out past [cap], so more cards than
         *  [cap] on screen at once cannot push each other out and fetch again in a loop (they go over the cap instead). */
        val shown: Map<String, Int> = emptyMap(),
        /** Retries so far per picture since the last drop, at most [maxRetries]; and a count that moves with each, so a
         *  card on screen asks again without leaving the screen (the iPhone asks again only when the card is drawn
         *  again; a card at the bottom of a chat would otherwise never get a picture whose first ask found no session). */
        val tries: Map<String, Int> = emptyMap(),
        val tick: Int = 0,
    ) {
        /** Whether to ask for [path] now: not kept, not already on its way. */
        fun wants(path: String): Boolean = path !in kept && path !in asked

        fun asking(path: String): Pictures<T> = copy(asked = asked + path)

        /** An answer that came back with nothing to keep: asked again only when [retry], at most [maxRetries] times
         *  (otherwise it stays asked, so it is not fetched again until the pictures are dropped). */
        fun failed(path: String, since: Int, retry: Boolean): Pictures<T> {
            if (since != generation || !retry) return this
            val n = tries[path] ?: 0
            if (n >= maxRetries) return this   // settled after the last retry
            return copy(asked = asked - path, tries = tries + (path to n + 1), tick = tick + 1)
        }

        /** Whether [path] has a retry left (the next [failed] with retry asks again rather than settling). */
        fun retriesLeft(path: String): Boolean = (tries[path] ?: 0) < maxRetries

        /** How long to wait before a retry is asked for: longer each time. */
        fun retryAfterMs(path: String): Long = 3_000L * ((tries[path] ?: 0) + 1)

        /** A fetch that found no card on screen for [path] by the time its turn came: not fetched, and asked again when
         *  a card is drawn again (not counted as a retry). */
        fun skipped(path: String, since: Int): Pictures<T> = if (since != generation) this else copy(asked = asked - path)

        /** A card showing [path] came on screen, or went. */
        fun onScreen(path: String): Pictures<T> = copy(shown = shown + (path to (shown[path] ?: 0) + 1))
        fun offScreen(path: String): Pictures<T> {
            val n = (shown[path] ?: 0) - 1
            return copy(shown = if (n > 0) shown + (path to n) else shown - path)
        }

        /** A decoded picture for [path], asked at generation [since]: kept only if no drop came in between; past [cap],
         *  the oldest not on screen goes (and is asked for again when drawn again). */
        fun keep(path: String, picture: T, since: Int): Pictures<T> {
            if (since != generation) return this
            var k = kept + (path to picture)
            var o = order.filter { it != path } + path
            var a = asked
            while (o.size > cap) {
                val oldest = o.firstOrNull { it != path && (shown[it] ?: 0) == 0 } ?: break
                o = o - oldest
                k = k - oldest
                a = a - oldest
            }
            return copy(kept = k, order = o, asked = a)
        }

        /** A memory warning: every picture goes, and answers on their way are not kept. The cards on screen stay counted. */
        fun dropped(): Pictures<T> = Pictures(generation = generation + 1, shown = shown)

        companion object {
            const val cap = 12
            const val maxRetries = 3
        }
    }
}
