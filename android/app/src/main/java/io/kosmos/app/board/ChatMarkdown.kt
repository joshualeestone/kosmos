package io.kosmos.app.board

/**
 * kosmos#8046 slice H: Markdown tables in a chat message, a port of the iPhone's (BoardLogic.swift, kosmos#9619 and
 * #9639). A bubble's text is read as inline Markdown ([Chat.spans]), which has no tables, so a message is first cut into
 * pieces: text, and tables. These are the board's own rules for what counts as a table (web/index.html pjTableCells,
 * pjTableAligns and pjRich's loop): a line is a table's header only when the next line is a separator, body rows run to
 * a line with no `|`, and nothing inside a code fence is a table (an unclosed fence runs to the end, as pjRich reads a
 * chat message). test-support/mdtable-cases.json holds the cases the board, the iPhone and this file are all tested
 * against, so a message is never a table in one place and pipes in another.
 *
 * Kotlin strings are UTF-16 and every delimiter here is one unit, so splitting by Char is splitting by code point (the
 * iPhone's Character trap, #9639, does not arise).
 */
object ChatMarkdown {
    enum class Align { UNSET, LEFT, RIGHT, CENTER }

    /** [rows] are each as wide as [header]: a missing cell is empty, an extra one is dropped. */
    data class Table(val header: List<String>, val aligns: List<Align>, val rows: List<List<String>>)

    sealed class Block {
        data class Text(val text: String) : Block()
        data class TableBlock(val table: Table) : Block()
    }

    /** What JavaScript's trim() removes: its white space and line ends, and the byte-order mark, but not U+0085. Kotlin's
     *  own trim() differs both ways (it keeps U+00A0, U+2007 and U+202F, and removes U+001C to U+001F). */
    private fun jsSpace(c: Char): Boolean = when (c) {
        '\t', '\n', '\u000B', '\u000C', '\r', ' ', '\u00A0', '\u1680', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF' -> true
        else -> c in '\u2000'..'\u200A'
    }

    private fun jsTrim(s: String): String = s.trim(::jsSpace)

    /** A row's cells: split on `|`, a leading and a trailing `|` being framing, not empty cells (pjTableCells). */
    fun tableCells(line: String): List<String> {
        var inner = jsTrim(line)
        if (inner.startsWith("|")) inner = inner.substring(1)
        if (inner.endsWith("|")) inner = inner.substring(0, inner.length - 1)
        return inner.split('|').map(::jsTrim)
    }

    /** A separator row's alignments, or null when the line is not one: it carries a `|` and a `-`, and every cell is
     *  dashes with an optional colon at either end (pjTableAligns). */
    fun tableAligns(line: String): List<Align>? {
        if ('-' !in line || '|' !in line) return null
        val out = ArrayList<Align>()
        for (c in tableCells(line)) {
            var body = c
            val left = body.startsWith(":")
            if (left) body = body.substring(1)
            val right = body.endsWith(":")
            if (right) body = body.substring(0, body.length - 1)
            if (body.isEmpty() || body.any { it != '-' }) return null
            out.add(if (left && right) Align.CENTER else if (right) Align.RIGHT else if (left) Align.LEFT else Align.UNSET)
        }
        return out.ifEmpty { null }
    }

    /** A fence's opening run of backticks, or null: three or more after any spaces and tabs, and no backtick after them. */
    private fun fenceOpen(line: String): Int? {
        val t = line.trimStart(' ', '\t')
        val run = t.takeWhile { it == '`' }.length
        return if (run >= 3 && '`' !in t.substring(run)) run else null
    }

    /** Whether a line closes a fence opened with [open] backticks: a bare run at least as long (pjRich takes no \r). */
    private fun fenceCloses(line: String, open: Int): Boolean {
        val t = line.trim(' ', '\t')
        return t.length >= open && t.all { it == '`' }
    }

    /** Readings kept by text, as the iPhone keeps them (BoardLogic's keptBlocks, kosmos#9639 item 1, which measured about
     *  470 ms to speak and 260 ms to draw a maximum-size table when every evaluation read it again). A row leaving the
     *  list and coming back, and each caller of one message (its pieces, its spoken words, its links), then read it once.
     *  The least recently used go first once the kept texts' cost passes [limit], counted as the iPhone counts it: the
     *  text's length in UTF-16 units times 20, plus 256 for the entry. Safe from any thread. */
    private class Kept<V : Any>(private val limit: Int) {
        private val map = LinkedHashMap<String, V>(16, 0.75f, true)
        private var cost = 0
        private fun costOf(k: String) = k.length * 20 + 256
        @Synchronized fun clear() { map.clear(); cost = 0 }
        @Synchronized fun get(k: String, read: (String) -> V): V {
            map[k]?.let { return it }
            val v = read(k); readings.incrementAndGet()
            map[k] = v; cost += costOf(k)
            val it = map.entries.iterator()
            while (cost > limit && map.size > 1 && it.hasNext()) { val e = it.next(); if (e.key == k) continue; cost -= costOf(e.key); it.remove() }
            return v
        }
    }
    private val keptBlocks = Kept<List<Block>>(20_000_000)
    private val keptSpoken = Kept<String>(20_000_000)
    private val keptLinks = Kept<List<MessageLink>>(5_000_000)

    /** Lets every kept reading go (round 9 review): on the system's low-memory signal, where the iPhone's NSCache is
     *  emptied for it (MainActivity.onTrimMemory), and at an account change, so one account's words are not kept
     *  for the next (ChatPollers.clear). They are read again when next shown. */
    fun forget() { keptBlocks.clear(); keptSpoken.clear(); keptLinks.clear() }

    /** The system's trim-memory [level]: lets the kept readings go on the levels that drop link pictures
     *  (LinkPreview.dropsOnTrim). True when it did. */
    fun trimmed(level: Int): Boolean = LinkPreview.dropsOnTrim(level).also { if (it) forget() }

    /** How many real readings the kept readings have done (a test reads it to see that a second reading of a text adds
     *  none, as the iPhone's logic suite does). */
    private val readings = java.util.concurrent.atomic.AtomicInteger()
    val keptReadings: Int get() = readings.get()

    /** The message as pieces in order. A message with no table is one [Block.Text] holding it exactly as given, so it
     *  draws as it always has. Kept by text (above). */
    fun blocks(s: String): List<Block> =
        if ('|' !in s) listOf(Block.Text(s))   // most messages have no pipe, so no table, and nothing to keep
        else keptBlocks.get(s, ::readBlocks)

    private fun readBlocks(s: String): List<Block> {
        val parts = s.split('\n')
        // A line that ended at a \n loses one \r before it, as /\r?\n/ splits; the last line keeps its own.
        val lines = parts.mapIndexed { n, part -> if (n < parts.size - 1 && part.endsWith("\r")) part.dropLast(1) else part }
        val blocks = ArrayList<Block>()
        val text = ArrayList<String>()
        var found = false
        // A piece beside a table loses its empty lines at its two ends: the space between pieces already separates them.
        fun flush() {
            while (text.firstOrNull() == "") text.removeAt(0)
            while (text.lastOrNull() == "") text.removeAt(text.size - 1)
            if (text.isNotEmpty()) blocks.add(Block.Text(text.joinToString("\n")))
            text.clear()
        }
        var i = 0
        while (i < lines.size) {
            val line = lines[i]
            val open = fenceOpen(line)
            if (open != null) {
                text.add(line); i++
                while (i < lines.size && !fenceCloses(lines[i], open)) { text.add(lines[i]); i++ }
                if (i < lines.size) { text.add(lines[i]); i++ }
                continue
            }
            val aligns = if ('|' in line && i + 1 < lines.size) tableAligns(lines[i + 1]) else null
            if (aligns != null) {
                val header = tableCells(line)
                val rows = ArrayList<List<String>>()
                var j = i + 2
                while (j < lines.size && '|' in lines[j]) {
                    val c = tableCells(lines[j])
                    rows.add(header.indices.map { if (it < c.size) c[it] else "" })
                    j++
                }
                flush()
                blocks.add(Block.TableBlock(Table(header, header.indices.map { if (it < aligns.size) aligns[it] else Align.UNSET }, rows)))
                found = true
                i = j
                continue
            }
            text.add(line); i++
        }
        flush()
        return if (found) blocks else listOf(Block.Text(s))
    }

    /** A cell as it is drawn, not as it was typed: its bold, code and link marks read as their words. */
    fun cellSpoken(cell: String): String = Chat.spans(cell).joinToString("") { when (it) { is Chat.Span.Text -> it.text; is Chat.Span.Link -> it.text } }

    /** What TalkBack reads for one body row: each cell after its column's header; an empty cell is skipped, a cell under
     *  an empty header is read bare. */
    fun rowSpoken(t: Table, row: Int, cell: (String) -> String = ::cellSpoken): String {
        if (row !in t.rows.indices) return ""
        return t.header.map(cell).zip(t.rows[row].map(cell)).filter { it.second.isNotEmpty() }
            .joinToString(", ") { (h, v) -> if (h.isEmpty()) v else "$h: $v" }
    }

    /** What TalkBack reads for a whole table: its headers, then each row (the iPhone's tableSpoken). */
    fun tableSpoken(t: Table, cell: (String) -> String = ::cellSpoken): String {
        val heads = t.header.map(cell).filter { it.isNotEmpty() }
        return (listOf(if (heads.isEmpty()) "Table" else "Table: " + heads.joinToString(", ")) + t.rows.indices.map { rowSpoken(t, it, cell) })
            .filter { it.isNotEmpty() }.joinToString(". ")
    }

    /** A message as TalkBack reads it where it has a table: its text pieces as drawn and each table as its rows, never
     *  pipe by pipe (the iPhone's messageSpoken). A message with no table is its text as drawn. */
    fun messageSpoken(s: String): String = if ('|' !in s) cellSpoken(s) else keptSpoken.get(s) { readSpoken(it) }

    private fun readSpoken(s: String): String = blocks(s).joinToString("\n") { b ->
        when (b) {
            is Block.Text -> cellSpoken(b.text)
            is Block.TableBlock -> tableSpoken(b.table)
        }
    }

    /** The links of a message with a table, in order (text pieces and cells alike), for the bubble's links sheet; none
     *  for a message without one, whose links keep their own stops (the iPhone's messageLinks, for the one-item bubble). */
    fun tableMessageLinks(s: String): List<String> = tableMessageLinkItems(s).map { it.url }

    /** kosmos#12082: a link in the links sheet: the address it opens, and its own words as drawn ([linkWords]), null when
     *  it has none. */
    data class MessageLink(val url: String, val words: String?)

    /** [tableMessageLinks] with each link's own words, for the sheet's labels ([linkLabels]). */
    fun tableMessageLinkItems(s: String): List<MessageLink> = if ('|' !in s) emptyList() else keptLinks.get(s, ::readLinks)

    private fun readLinks(s: String): List<MessageLink> {
        val b = blocks(s)
        if (b.none { it is Block.TableBlock }) return emptyList()
        val of = { text: String -> Chat.spans(text).filterIsInstance<Chat.Span.Link>().map { MessageLink(it.url, linkWords(it.text, it.url)) } }
        return b.flatMap { when (it) {
            is Block.Text -> of(it.text)
            is Block.TableBlock -> (listOf(it.table.header) + it.table.rows).flatten().flatMap(of)
        } }
    }

    /** The most custom actions Android takes on one element: Compose 1.7.3 has 32 action ids and throws ("Can't have
     *  more than 32 custom actions for one widget") once a list reaches 32 (its check is size < 32), whenever anything
     *  reads the screen, TalkBack or a layout dump (the tables-8046 device run crashed at exactly 32). Why a table
     *  message's links are one action ([linksAction]) and not one each: a message can hold far more. */
    const val maxCustomActions = 31

    /** The one TalkBack action on a table message that opens its links in a sheet, each its own stop (tablelinks-8046).
     *  "Message", not "table": it holds the links of the words around the table too. */
    const val linksAction = "Links in this message"

    /** The heading of that sheet. */
    const val linksTitle = "Links"

    /** The site a link opens, with its port when it has one, as the iPhone's Board.linkHost names it (LinkPreview.hostOf
     *  is that rule on Android: no user info, an IPv6 host without its brackets, a port read as a number); the address
     *  itself when it has none. kosmos#12083: this dropped the port, so "x.example:8443" read "x.example" here only. */
    fun linkHost(url: String): String = LinkPreview.hostOf(url) ?: url

    /** [linkLabels] for addresses alone, with no words. */
    fun linkActionLabels(urls: List<String>): List<String> = linkLabels(urls.map { MessageLink(it, null) })

    /** kosmos#12082: the longest a link's words are read, in code points (the iPhone counts unicode scalars alike). */
    const val linkWordsMax = 60

    // The spaces written out, as Chat's inline rule does: `\s` is ASCII on the desktop JVM and Unicode on Android's ICU.
    private val spaces = Regex("[ \\t\\n\\u000B\\f\\r\\u0085\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]+")

    /** kosmos#12082: a link's own words as the links sheet reads them (the iPhone's Board.linkWords; the cases are
     *  test-support/linkwords-12082-cases.json): emphasis marks dropped ([Chat.spans]; the iPhone's drawn characters),
     *  runs of spaces made one, cut to [linkWordsMax] then an ellipsis. Null when there are none, or when they are only
     *  the address (the url as typed or with its percent-encoding read back, without its scheme, a leading www. or a
     *  trailing slash, or the host), so a bare address reads as before. The address test runs on the words as typed
     *  first: a bare address read as Markdown loses its underscores ("__init__.py" would be bold), so it is never read so. */
    fun linkWords(shown: String, url: String): String? {
        val host = linkHost(url)
        val address = setOf(bare(url), bare(percentDecoded(url)), bare(host))
        if (bare(shown.replace(spaces, " ").trim()) in address) return null
        val w = Chat.spans(shown).joinToString("") { when (it) { is Chat.Span.Text -> it.text; is Chat.Span.Link -> it.text } }
            .replace(spaces, " ").trim()
        if (w.isEmpty() || bare(w) in address || bare(percentDecoded(w)) in address) return null
        val n = w.codePointCount(0, w.length)
        return if (n <= linkWordsMax) w else w.substring(0, w.offsetByCodePoints(0, linkWordsMax)).trimEnd() + "\u2026"
    }

    private val scheme = Regex("^[a-z][a-z0-9+.-]*://")
    private fun bare(s: String) = s.lowercase(java.util.Locale.ROOT).replace(scheme, "").removePrefix("www.").trimEnd('/')

    // %XX read back as UTF-8 (a plus stays a plus, unlike a form's decoding); the address as given when it does not decode.
    private fun percentDecoded(s: String): String =
        try { java.net.URLDecoder.decode(s.replace("+", "%2B"), "UTF-8") } catch (_: Exception) { s }

    /** "Open link to <host>", numbered when there are several ("Open link 2 to <host>"), with the link's own words after
     *  the host when it has them ("Open link 2 to github.com: release notes", kosmos#12082). The host comes straight
     *  after the number, always, so words a message writes ("notes, to github.com") cannot stand where it is read. */
    fun linkLabels(links: List<MessageLink>): List<String> = links.mapIndexed { i, l ->
        "Open link" + (if (links.size > 1) " ${i + 1}" else "") + " to " + linkHost(l.url) + (l.words?.let { ": $it" } ?: "")
    }

    // MARK: sizes (the iPhone's kosmos#9696, BoardLogic.swift on main: tableBudget, tableColumnFloors, tableColumnWidths)

    /** A bubble's inset on each side (the iPhone's bubbleInset, Android's 14 dp bubble padding). */
    const val bubbleInset = 14.0

    /** The width a table is given in a bubble of [bubbleWidth] at most: the bubble less its inset on both sides, never
     *  less than nothing. An estimate from the screen, never the width a layout pass offers. */
    fun budget(bubbleWidth: Double, inset: Double = bubbleInset): Double = maxOf(0.0, bubbleWidth - 2 * inset)

    /** The styles a cell's words can be drawn in: plain body text, the header's semibold, bold marks, code. */
    enum class WordStyle { REGULAR, SEMIBOLD, STRONG, CODE }

    /** Each column's floor for [columnWidths]: [floor], or the column's longest word plus [inset] on each side when that
     *  is wider. A word is measured (by [measure]) in each style its cell may draw it in, plus [slack], and counts for at
     *  most [wordCap], so text with no spaces (Chinese, Japanese, a long address) cannot hold its column wide. [drawn] is
     *  the table as its cells are drawn; [raw] the same table as typed, whose marks say which styles a cell has. */
    fun columnFloors(drawn: Table, raw: Table, measure: (String, WordStyle) -> Double,
                     floor: Double, wordCap: Double, inset: Double, slack: Double): List<Double> {
        fun styles(typed: String, header: Boolean): List<WordStyle> {
            val out = arrayListOf(if (header) WordStyle.SEMIBOLD else WordStyle.REGULAR)
            if ("**" in typed || "__" in typed) out.add(WordStyle.STRONG)
            if ("`" in typed) out.add(WordStyle.CODE)
            return out
        }
        // Words between white space, as the iPhone's Character.isWhitespace splits them; by Char.isWhitespace, never a
        // regex `\s`, which is ASCII on the desktop JVM and Unicode on Android's ICU (the tests would not see a device's).
        // Kotlin's isWhitespace already takes the no-break spaces (U+00A0, U+2007, U+202F, as isSpaceChar); U+0085 (next
        // line) is white space to Swift and not to it, so it is added. U+001C to U+001F are the other way round, left as
        // Kotlin has them: control characters, never typed into a table.
        fun words(text: String): List<String> {
            val out = ArrayList<String>(); val w = StringBuilder()
            for (c in text) if (c.isWhitespace() || c == '\u0085') { if (w.isNotEmpty()) { out.add(w.toString()); w.clear() } } else w.append(c)
            if (w.isNotEmpty()) out.add(w.toString())
            return out
        }
        fun longest(text: String, st: List<WordStyle>): Double =
            words(text).maxOfOrNull { w -> st.maxOf { measure(w, it) } } ?: 0.0
        fun cell(row: List<String>, k: Int) = if (k < row.size) row[k] else ""
        return drawn.header.indices.map { k ->
            var words = longest(drawn.header[k], styles(cell(raw.header, k), header = true))
            for (r in drawn.rows.indices) {
                val typed = if (r < raw.rows.size) cell(raw.rows[r], k) else ""
                words = maxOf(words, longest(cell(drawn.rows[r], k), styles(typed, header = false)))
            }
            maxOf(floor, if (words > 0) minOf(words + slack, wordCap) + 2 * inset else 0.0)
        }
    }

    /** A table's column widths in a bubble. [natural] is each column's widest cell, [cap] the most any column takes,
     *  [floors] the least each column is narrowed to (its longest word, so words are not split), [budget] the width for
     *  the whole table. Capped columns that fit are kept. Otherwise every column above one common level is brought down
     *  to it, the level being the highest at which the table fits, so the narrower columns keep their width and only the
     *  wider ones wrap more. A column never goes under its floor; when the floors alone are wider than the budget, the
     *  table is wider than the bubble and scrolls. */
    fun columnWidths(natural: List<Double>, cap: Double, floors: List<Double>, budget: Double): List<Double> {
        val capped = natural.map { maxOf(0.0, minOf(cap, it)) }
        if (capped.sum() <= budget) return capped
        val low = capped.indices.map { minOf(capped[it], maxOf(0.0, if (it < floors.size) floors[it] else 0.0)) }
        fun at(level: Double) = capped.indices.map { minOf(capped[it], maxOf(low[it], level)) }
        // The total only grows with the level, so the highest level that fits is found by halving; 60 halvings narrow it
        // below the spacing of doubles at any column width, so a whole level that fits is reached exactly.
        var lo = 0.0
        var hi = capped.maxOrNull() ?: 0.0
        repeat(60) {
            val mid = (lo + hi) / 2
            if (at(mid).sum() <= budget) lo = mid else hi = mid
        }
        return at(kotlin.math.floor(lo))
    }
}
