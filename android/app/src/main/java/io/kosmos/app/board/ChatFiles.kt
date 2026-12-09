package io.kosmos.app.board

import java.util.Locale

/**
 * kosmos#8046 slice E1: a file in the native chat (the iPhone's "Files" in ios/Kosmos/BoardLogic.swift on origin/main,
 * kosmos#7016 part 2, and the board's pjFiles, pjAttachmentCard, pjFileWord, pjSize). Pure, so the JVM tests pin every
 * decision; ChatFileCards only draws and ChatFileOpener only fetches and hands over. Each function names the iPhone
 * function it ports.
 */
object ChatFiles {

    /** Board.Attachment. [kind] is image, pdf, text or other (anything else the Mac says is other). [url] is the Mac's
     *  own address for the file, only ever /api/attachment/<24 hex>. [incomplete]: the Mac found a zip-based file's
     *  ending missing (kosmos#9016). */
    data class Attachment(
        val id: String,
        val name: String,
        val type: String,
        val size: Long?,
        val kind: String,
        val url: String,
        val incomplete: Boolean = false,
    )

    /** Board.parseAttachments: `attachments` when it has any, else `attachment`; a file whose address is not the
     *  board's own file route is dropped, so a row can never point the phone at another host or path. */
    fun parse(row: Map<*, *>): List<Attachment> {
        val many = (row["attachments"] as? List<*>).orEmpty().mapNotNull { it as? Map<*, *> }
        val list = many.ifEmpty { listOfNotNull(row["attachment"] as? Map<*, *>) }
        return list.mapNotNull { a ->
            val url = a["url"] as? String ?: return@mapNotNull null
            val id = attachmentId(url) ?: return@mapNotNull null
            val name = (a["name"] as? String)?.trim()
            val kind = a["kind"] as? String ?: "other"
            Attachment(
                id = id, name = if (name.isNullOrEmpty()) "a file" else name, type = a["type"] as? String ?: "",
                size = integer(a["size"]), kind = if (kind in setOf("image", "pdf", "text")) kind else "other", url = url,
                incomplete = a["incomplete"] == true,
            )
        }
    }

    /** A whole, non-negative number of bytes (JSON numbers reach here as Int, Long or Double). */
    private fun integer(v: Any?): Long? = when (v) {
        is Int -> v.toLong()
        is Long -> v
        is Double -> if (v.isFinite() && v == Math.floor(v)) v.toLong() else null
        else -> null
    }?.takeIf { it >= 0 }

    /** Board.attachmentId: the id in a file's route, only when the route is exactly /api/attachment/<24 lowercase hex>. */
    fun attachmentId(url: String): String? {
        val prefix = "/api/attachment/"
        if (!url.startsWith(prefix)) return null
        val id = url.removePrefix(prefix)
        return if (id.length == 24 && id.all { it in "0123456789abcdef" }) id else null
    }

    /** Board.isBoardPath: one of the board's own routes: starts /api/, and no "..", no "//", no backslash. Stricter than
     *  the iPhone's "no scheme" test: any colon is refused (a file route never has one). */
    fun isBoardPath(s: String): Boolean =
        s.startsWith("/api/") && !s.contains("..") && !s.contains("//") && !s.contains('\\') && !s.contains(':')

    /** Board.attachmentRequest: a GET for one of the Mac's file routes, through the chat's own session (Board.macRequest).
     *  null for a path that is not the board's own, for a Mac not reached over https (the session cookie never goes
     *  out in the clear, whatever the phone's own cleartext rule), or with no session. */
    fun attachmentRequest(mac: String, path: String, cookie: String?): BoardRequest? {
        if (!mac.lowercase(Locale.ROOT).startsWith("https://")) return null
        if (!isBoardPath(path) || attachmentId(path) == null) return null
        return Board.macRequest(mac, "GET", path.removePrefix("/"), cookie, accept = "*/*")
    }

    /** Board.bareType (kosmos#8966): a MIME type without its parameters, lowercased; leading ";" and spaces skipped. */
    fun bareType(type: String): String {
        val rest = type.dropWhile { it == ';' || it == ' ' || it == '\t' }
        return rest.substringBefore(';').trim().lowercase(Locale.ROOT)
    }

    /** Board.fileWord (pjFileWord): what a business person calls the file. */
    fun fileWord(type: String, name: String, kind: String): String {
        val t = bareType(type)
        val ext = Regex("""\.([A-Za-z0-9]+)$""").find(name)?.groupValues?.get(1)?.lowercase(Locale.ROOT).orEmpty()
        return when {
            t == "application/pdf" || ext == "pdf" -> "PDF"
            Regex("wordprocessingml|msword").containsMatchIn(t) || ext in setOf("doc", "docx") -> "Word document"
            Regex("spreadsheetml|ms-excel").containsMatchIn(t) || ext in setOf("xls", "xlsx") -> "Excel spreadsheet"
            Regex("presentationml|ms-powerpoint").containsMatchIn(t) || ext in setOf("ppt", "pptx") -> "PowerPoint"
            t.startsWith("image/") || kind == "image" -> "Image"
            ext == "csv" -> "CSV"
            ext == "md" || t == "text/markdown" -> "Text"
            t.startsWith("text/") || kind == "text" -> "Text"
            ext.isNotEmpty() -> ext.uppercase(Locale.ROOT) + " file"
            else -> "File"
        }
    }

    /** Board.sizeText (pjSize, kosmos#9847). */
    fun sizeText(bytes: Long?): String {
        val n = bytes ?: return ""
        if (n < 0) return ""
        if (n < 1024) return "$n " + if (n == 1L) "byte" else "bytes"
        if (n < 1024 * 1024) return "${Math.round(n / 1024.0)} KB"
        return String.format(Locale.ROOT, "%.1f MB", n / (1024.0 * 1024.0))
    }

    /** Board.incompleteWords: the board's words for a file the Mac found cut short (kosmos#9016). */
    const val incompleteWords = "incomplete upload, please send again"

    /** Board.attachmentMeta: "PDF · 2.4 MB", and for a cut-short file "· incomplete upload, please send again". */
    fun attachmentMeta(a: Attachment): String =
        listOf(fileWord(a.type, a.name, a.kind), sizeText(a.size), if (a.incomplete) incompleteWords else "")
            .filter { it.isNotEmpty() }.joinToString(" · ")

    /** Test tags for the lines under a files row's cards, which the label says and TalkBack is not given (fileslabel). */
    const val timeLineTag = "files-time-line"
    const val notSentLineTag = "files-not-sent-line"

    /** Board.wordsShown (pjWords): a post made with no words carries the file names as its text; the cards say them, so
     *  the text is not drawn too. */
    fun wordsShown(text: String, files: List<Attachment>): String =
        if (files.isNotEmpty() && text.trim() == files.joinToString(", ") { it.name }) "" else text

    /** Board.isWebDocument (kosmos#8953): a file a viewer would draw as a web page or a markup document, which can load
     *  from elsewhere. Judged by its saved name's extension and by its MIME type (the Mac keeps whatever type the sender
     *  gave). Android has no UTType, so the markup types are named. Such a file is never handed to another app. */
    fun isWebDocument(name: String, type: String, lookup: MimeLookup): Boolean {
        val ext = extensionOf(savedName(name, type, lookup))
        if (ext in webExtensions) return true
        return isMarkupType(bareType(type)) || (ext.isNotEmpty() && lookup.typeFor(ext)?.let { isMarkupType(bareType(it)) } == true)
    }

    private val webExtensions = setOf("html", "htm", "xhtml", "xht", "shtml", "svg", "svgz", "xml", "webarchive", "mht", "mhtml")

    /** The iPhone's conformance to .html, .xml, .svg and .webArchive, spelled as MIME types. */
    internal fun isMarkupType(t: String): Boolean =
        t == "text/html" || t == "application/xhtml+xml" || t == "text/xml" || t == "application/xml" ||
            t.endsWith("+xml") || t == "application/x-webarchive" || t == "message/rfc822" || t == "multipart/related" ||
            t == "application/x-mimearchive"

    /** Board.fileAnswerAccepted (kosmos#8953): whether a fetched answer is the file asked for. A page or markup file only
     *  as a download (`Content-Disposition: attachment`), which every file route of the board sends and a sign-in page
     *  never does; any other file is refused when the answer is a page (the gate's sign-in page can stand in for it). */
    fun fileAnswerAccepted(webDocument: Boolean, contentType: String, disposition: String, lookup: MimeLookup): Boolean {
        val type = bareType(contentType)
        val download = disposition.trim().lowercase(Locale.ROOT).startsWith("attachment")
        if (webDocument) return download
        return !(type.startsWith("text/html") || isWebDocument("", type, lookup))
    }

    /** The phone's own knowledge of extensions and types (MimeTypeMap on a device, a fixed map in the tests). */
    interface MimeLookup {
        /** The MIME type an extension stands for, or null when the phone does not know it. */
        fun typeFor(ext: String): String?
        /** The extension a MIME type is saved under, or null. */
        fun extFor(type: String): String?
    }

    private fun extensionOf(name: String): String = rawExtension(name).lowercase(Locale.ROOT)

    /** The text after the name's last dot, as written (empty for none, a leading dot alone, or a trailing dot). */
    private fun rawExtension(name: String): String {
        val dot = name.lastIndexOf('.')
        return if (dot <= 0 || dot == name.length - 1) "" else name.substring(dot + 1)
    }

    /** Board.savedName: the name the file is saved under: its own name, never a path, never hidden, never empty, cut to
     *  200 UTF-8 bytes at a whole character with its extension kept, and with an extension a viewer can pick an app by
     *  (from its type, when the name has none the phone knows). */
    fun savedName(name: String, type: String, lookup: MimeLookup): String {
        // No control or format characters (a NUL ends a path where it stands), joiners (U+200C, U+200D) kept.
        val visible = buildString {
            var i = 0
            while (i < name.length) {
                val cp = name.codePointAt(i)
                val t = Character.getType(cp)
                val drop = t == Character.CONTROL.toInt() || (t == Character.FORMAT.toInt() && cp != 0x200C && cp != 0x200D)
                if (!drop) appendCodePoint(cp)
                i += Character.charCount(cp)
            }
        }
        val cleaned = trimDotsAndSpace(visible.replace('/', '-').replace(':', '-'))
        // Lowercased on Android (the iPhone keeps its case): the app's FileProvider answers a file's type from its
        // extension as written, and on Android 7 to 9 that lookup is case-sensitive, so "photo.JPG" would be offered
        // as one type and read as another.
        val ext = rawExtension(cleaned).lowercase(Locale.ROOT)
        val keepExt = ext.isNotEmpty() && ext.toByteArray(Charsets.UTF_8).size <= 16
        val stem = if (keepExt) cleaned.substring(0, cleaned.length - rawExtension(cleaned).length - 1) else cleaned
        val room = 200 - if (keepExt) ext.toByteArray(Charsets.UTF_8).size + 1 else 0
        val kept = StringBuilder()
        var used = 0
        for (ch in characters(stem)) {
            val bytes = ch.toByteArray(Charsets.UTF_8).size
            if (used + bytes > room) break
            kept.append(ch); used += bytes
        }
        val cut = if (keepExt) (if (kept.isEmpty()) "file" else kept.toString()) + "." + ext else trimDotsAndSpace(kept.toString())
        var base = if (cut.isEmpty()) "file" else cut
        val known = extensionOf(base).let { it.isNotEmpty() && lookup.typeFor(it) != null }
        if (!known) lookup.extFor(bareType(type))?.let { add ->
            // Room is left for the type's extension, so the name stays within 200 bytes with it added (the iPhone
            // adds it after the cut and can pass 200).
            val budget = 200 - add.toByteArray(Charsets.UTF_8).size - 1
            if (base.toByteArray(Charsets.UTF_8).size > budget) base = cutToBytes(base, budget).ifEmpty { "file" }
            base += ".$add"
        }
        return base
    }

    /** [s] cut to at most [max] UTF-8 bytes at a whole character, its ends then trimmed of dots and spaces. */
    private fun cutToBytes(s: String, max: Int): String {
        val kept = StringBuilder()
        var used = 0
        for (ch in characters(s)) {
            val bytes = ch.toByteArray(Charsets.UTF_8).size
            if (used + bytes > max) break
            kept.append(ch); used += bytes
        }
        return trimDotsAndSpace(kept.toString())
    }

    private fun trimDotsAndSpace(s: String): String = s.trim { it == '.' || it.isWhitespace() }

    /**
     * The text as whole characters, as Swift's Character splits it for the cases a file name meets: a mark, a variation
     * selector, a skin tone, a tag and a zero-width joiner stay with the character before them, and so does whatever
     * follows a joiner (a family emoji is one character), and two regional indicators make one flag. Written out rather
     * than java.text.BreakIterator, whose clusters differ between Java versions (an emoji's skin tone is its own
     * character on older ones).
     */
    internal fun characters(s: String): List<String> {
        val out = ArrayList<String>()
        val cur = StringBuilder()
        var joined = false
        var flagHalf = false   // the character so far is one regional indicator, waiting for its pair
        var i = 0
        while (i < s.length) {
            val cp = s.codePointAt(i)
            val type = Character.getType(cp)
            val extends = type == Character.NON_SPACING_MARK.toInt() || type == Character.ENCLOSING_MARK.toInt() ||
                type == Character.COMBINING_SPACING_MARK.toInt() || cp in 0xFE00..0xFE0F || cp in 0x1F3FB..0x1F3FF ||
                cp in 0xE0020..0xE007F || cp == 0x200D
            val indicator = cp in 0x1F1E6..0x1F1FF
            val pairs = indicator && flagHalf
            if (cur.isNotEmpty() && !extends && !joined && !pairs) { out.add(cur.toString()); cur.setLength(0) }
            cur.appendCodePoint(cp)
            joined = cp == 0x200D
            flagHalf = indicator && !pairs
            i += Character.charCount(cp)
        }
        if (cur.isNotEmpty()) out.add(cur.toString())
        return out
    }

    /** A file Android hands to one of its installers: an app package, or a certificate, a credential
     *  or a Wi-Fi setup, which the system offers to install. Nothing on the iPhone installs a file from a
     *  chat, so the phone never opens one here. By the saved name's extension or the sender's type. */
    fun isInstaller(savedName: String, type: String): Boolean =
        extensionOf(savedName) in installerExtensions || bareType(type) in installerTypes

    private val installerExtensions = setOf("apk", "apks", "xapk", "apkm", "aab", "jar", "dex", "crt", "cer", "der", "pem", "p12", "pfx", "p7b", "p7c")
    private val installerTypes = setOf(
        "application/vnd.android.package-archive", "application/x-x509-ca-cert", "application/x-x509-user-cert",
        "application/x-x509-server-cert", "application/pkix-cert", "application/x-pem-file", "application/x-pkcs12",
        "application/x-pkcs7-certificates", "application/x-wifi-config",
    )

    /** Whether the phone opens [a] here: never a web page or markup file (isWebDocument), never an app package, and
     *  never a file whose saved name the phone has no type for: it would go over as plain bytes, and an app
     *  that judges such bytes by their content could draw a page from them. */
    fun opensHere(a: Attachment, lookup: MimeLookup): Boolean {
        val saved = savedName(a.name, a.type, lookup)
        val known = knownType(saved, lookup)
        // A file the row says is over the cap keeps the computer line rather than a tap that downloads 100 MB to fail
        // every time.
        if ((a.size ?: 0L) > maxFileBytes) return false
        // The phone's own type for the extension is checked too: it is what picks the app, so an extension
        // missing from the list above that the phone takes for an installer's type still never goes to one.
        return !isWebDocument(a.name, a.type, lookup) && !isInstaller(saved, a.type) && known != null && known !in installerTypes
    }

    /** Whether the Mac's answer is the file, decided before a byte is kept (out of the fetch, so it is tested):
     *  a 200, the only answer the board's file route sends for a whole file (so a 204 with nothing in it, a part, and a
     *  redirect, which is never followed, are all refused), no longer than [maxFileBytes] by its declared
     *  length (-1, not declared, is capped while reading), and not the gate's sign-in page ([fileAnswerAccepted]).
     *  Stricter than the iPhone, which asks this only of a page: the answer must also say it is a download
     *  (Content-Disposition: attachment), as the board's file route has said for every file since it was written
     *  (kosmos#389), so a page the gate or a proxy sends with any other type is never saved as the file. */
    fun answerIsTheFile(code: Int, contentLength: Long, contentType: String, disposition: String, lookup: MimeLookup,
                        cap: Long = maxFileBytes): Boolean =
        code == 200 && contentLength <= cap && isDownload(disposition) && fileAnswerAccepted(false, contentType, disposition, lookup)

    private fun isDownload(disposition: String): Boolean = disposition.trim().lowercase(Locale.ROOT).startsWith("attachment")

    /** The phone's type for the saved name's extension; plain bytes (octet-stream, which the phone answers for
     *  ".bin" and the like) counts as not known, since an app could sniff it into a page. */
    private fun knownType(savedName: String, lookup: MimeLookup): String? =
        extensionOf(savedName).takeIf { it.isNotEmpty() }?.let { lookup.typeFor(it) }
            ?.takeIf { bareType(it) != "application/octet-stream" }

    /** The type the file is handed over as: by its saved name's extension, as the iPhone's viewer picks by the saved
     *  name and as the FileProvider reports it, never the sender's own type, which could pick another kind of app.
     *  An extension the phone does not know hands it over as plain bytes. */
    fun intentType(savedName: String, lookup: MimeLookup): String = knownType(savedName, lookup) ?: "application/octet-stream"

    /** FileCardState (ChatFiles.swift): where one card is. */
    enum class CardState { READY, LOADING, FAILED }

    /** FilesBubble.busy: one file at a time; while one is on its way, a tap on any card does nothing. */
    fun mayOpen(states: Map<String, CardState>): Boolean = states.values.none { it == CardState.LOADING }

    /** The line a card says under its meta when the phone will not open it here (whatever [opensHere] refuses: a web
     *  page or markup file, an installer or certificate, a type the phone does not know, a file over the cap), and
     *  when the last open failed. */
    const val onComputerLine = "Open it on your computer's board"
    const val failedLine = "Could not open it. Tap to try again."
    const val noAppLine = "No app on this phone opens this kind of file."

    /** The iPhone's largest file (Board.maxFileBytes): a larger answer is not saved. */
    const val maxFileBytes = 100L * 1024 * 1024
}
