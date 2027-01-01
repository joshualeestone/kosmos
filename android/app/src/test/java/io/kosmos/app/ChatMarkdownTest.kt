package io.kosmos.app

import io.kosmos.app.board.BoardJson
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatMarkdown
import io.kosmos.app.board.ChatMarkdown.Align
import io.kosmos.app.board.ChatMarkdown.Block
import io.kosmos.app.board.ChatMarkdown.Table
import io.kosmos.app.board.ChatMarkdown.WordStyle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

/** kosmos#8046 slice H: Markdown tables and italics in a chat bubble, against the board's and the iPhone's cases. */
@RunWith(RobolectricTestRunner::class) // the shared cases are read with BoardJson (org.json is an Android stub on the plain JVM)
class ChatMarkdownTest {
    private fun repoFile(path: String): File {
        var d: File? = File("").absoluteFile
        while (d != null) {
            val f = File(d, path)
            if (f.isFile) return f
            d = d.parentFile
        }
        error("$path not found above " + File("").absolutePath)
    }

    private fun tableOf(m: Map<*, *>) = Table(
        (m["header"] as List<*>).map { it as String },
        (m["aligns"] as List<*>).map { when (it) { "left" -> Align.LEFT; "right" -> Align.RIGHT; "center" -> Align.CENTER; else -> Align.UNSET } },
        (m["rows"] as List<*>).map { r -> (r as List<*>).map { it as String } },
    )

    // test-support/mdtable-cases.json: the cases the board (web.mdtable-cases-9619.test.js) and the iPhone
    // (ios/LogicTests/room) are tested against, read as a chat message reads them (pjRich; room_tables is a room post's).
    @Test fun theSharedCasesReadAsTheBoardAndTheIphoneReadThem() {
        val cases = BoardJson.parse(repoFile("test-support/mdtable-cases.json").readText())!!["cases"] as List<*>
        assertTrue("the shared cases were read (${cases.size})", cases.size >= 30)
        var withTables = 0
        for (c in cases) {
            c as Map<*, *>
            val name = c["name"] as String
            val text = c["text"] as String
            val blocks = ChatMarkdown.blocks(text)
            val want = (c["tables"] as List<*>).map { tableOf(it as Map<*, *>) }
            assertEquals("case '$name': the tables found", want, blocks.filterIsInstance<Block.TableBlock>().map { it.table })
            val kept = blocks.filterIsInstance<Block.Text>().joinToString("\n") { it.text }
            for (k in c["text_kept"] as List<*>) assertTrue("case '$name': kept as text: $k", (k as String) in kept)
            if (want.isEmpty()) assertEquals("case '$name': no table, the message is one piece exactly as given", listOf(Block.Text(text)), blocks)
            else withTables++
        }
        assertTrue("control: most cases hold a table ($withTables)", withTables >= 15)
    }

    @Test fun piecesAroundATable() {
        val one = Table(listOf("a"), listOf(Align.UNSET), listOf(listOf("1")))
        assertEquals(listOf(Block.Text("intro"), Block.TableBlock(one), Block.Text("after")),
            ChatMarkdown.blocks("intro\n\n| a |\n|---|\n| 1 |\n\n\nafter\n"))
        assertEquals(listOf(Block.Text("no pipe here\n\n")), ChatMarkdown.blocks("no pipe here\n\n"))
        assertTrue("control: a bare table is read as one", ChatMarkdown.blocks("| a |\n|---|\n| 1 |").single() is Block.TableBlock)
        // Cells trim as JavaScript's trim() does: a byte-order mark and a form feed go, U+0085 and nothing else stays.
        assertEquals(listOf("a", "b"), ChatMarkdown.tableCells("|﻿ a \u000C| b |"))
        assertEquals(listOf("a\u0085", "b"), ChatMarkdown.tableCells("| a\u0085 | b |"))
        assertEquals(listOf("a", "b"), ChatMarkdown.tableCells("| a | b |"))
    }

    @Test fun talkBackReadsATableAsItsRows() {
        assertEquals("Here:\nTable: Agent, Red. Agent: Ana, Red: 0",
            ChatMarkdown.messageSpoken("Here:\n| Agent | Red |\n|---|--:|\n| Ana | 0 |"))
        assertEquals("plain | words", ChatMarkdown.messageSpoken("plain | words"))
        val t = Table(listOf("Agent", "", "Red"), listOf(Align.UNSET, Align.UNSET, Align.RIGHT), listOf(listOf("Ana", "x", "0")))
        assertEquals("Agent: Ana, x, Red: 0", ChatMarkdown.rowSpoken(t, 0))
        assertEquals("", ChatMarkdown.rowSpoken(t, 3))
        assertEquals("Table", ChatMarkdown.tableSpoken(Table(listOf("", ""), listOf(Align.UNSET, Align.UNSET), listOf(listOf("", "")))))
        assertEquals("Table: Agent, Red", ChatMarkdown.tableSpoken(Table(listOf("Agent", "", "Red"), List(3) { Align.UNSET }, emptyList())))
        // A cell is read as drawn, never as typed.
        val marked = Table(listOf("**Name**", "Note"), listOf(Align.UNSET, Align.UNSET), listOf(listOf("`Ana`", "see [the card](https://example.com)")))
        assertEquals("Table: Name, Note. Name: Ana, Note: see the card", ChatMarkdown.tableSpoken(marked))
        // With cells already drawn, they are not read again.
        assertEquals("Table: *x*. *x*: a", ChatMarkdown.tableSpoken(Table(listOf("*x*"), listOf(Align.UNSET), listOf(listOf("a")))) { it })
        // A message without a table is read as drawn, its marks gone (as the bubble draws it).
        assertEquals("bold and italic", ChatMarkdown.messageSpoken("**bold** and *italic*"))
    }

    @Test fun aTableMessagesLinksAreTheBubblesActions() {
        val m = "See https://a.example/x\n| Doc | Link |\n|---|---|\n| One | [here](https://b.example/y) |"
        assertEquals(listOf("https://a.example/x", "https://b.example/y"), ChatMarkdown.tableMessageLinks(m))
        assertEquals(listOf("Open link 1 to a.example", "Open link 2 to b.example"), ChatMarkdown.linkActionLabels(ChatMarkdown.tableMessageLinks(m)))
        assertEquals(listOf("Open link to a.example"), ChatMarkdown.linkActionLabels(listOf("https://a.example/x")))
        // Control: a message without a table keeps its links as their own stops, so none are given here.
        assertEquals(emptyList<String>(), ChatMarkdown.tableMessageLinks("See https://a.example/x | and a pipe"))
        // kosmos#12082: the sheet reads the "here" of [here](...) as that link's own words; the bare address has none.
        assertEquals(listOf("Open link 1 to a.example", "Open link 2 to b.example: here"),
            ChatMarkdown.linkLabels(ChatMarkdown.tableMessageLinkItems(m)))
    }

    // kosmos#12082: test-support/linkwords-12082-cases.json, the cases the iPhone (ios/LogicTests/main.swift) reads too.
    @Test fun theSharedLinkWordCasesReadAsTheIphoneReadsThem() {
        val cases = BoardJson.parse(repoFile("test-support/linkwords-12082-cases.json").readText())!!["cases"] as List<*>
        assertTrue("the shared link word cases were read (${cases.size})", cases.size >= 10)
        for (c in cases) {
            c as Map<*, *>
            val name = c["name"] as String
            val want = (c["labels"] as List<*>).map { it as String }
            assertEquals("case '$name'", want, ChatMarkdown.linkLabels(ChatMarkdown.tableMessageLinkItems(c["text"] as String)))
        }
    }

    @Test fun aLinksOwnWordsAreReadOnlyWhenTheyAreNotTheAddress() {
        assertEquals("release notes", ChatMarkdown.linkWords("  release \n notes ", "https://g.example/r"))
        assertEquals(null, ChatMarkdown.linkWords("   ", "https://g.example/r"))
        assertEquals(null, ChatMarkdown.linkWords("G.example/r/", "https://g.example/r"))
        assertEquals(null, ChatMarkdown.linkWords("www.g.example", "https://g.example/r"))
        assertEquals("g.example/other", ChatMarkdown.linkWords("g.example/other", "https://g.example/r"))
        // Cut by code points, so an emoji (two UTF-16 units) is never split, as the iPhone counts unicode scalars.
        val cut = ChatMarkdown.linkWords("\uD83D\uDE00".repeat(70), "https://g.example/r")!!
        assertEquals(ChatMarkdown.linkWordsMax + 1, cut.codePointCount(0, cut.length))
        assertTrue(cut.endsWith("\uD83D\uDE00\u2026"))
    }

    // MARK: kosmos#9696's column fitting, the iPhone's own cases (ios/LogicTests/room on main).

    private fun w(n: List<Double>, cap: Double, floors: List<Double>, b: Double) = ChatMarkdown.columnWidths(n, cap, floors, b)

    @Test fun columnsNarrowToTheHighestLevelThatFits() {
        assertEquals(listOf(50.0, 80.0), w(listOf(50.0, 80.0), 200.0, listOf(72.0, 72.0), 300.0))
        assertEquals(listOf(200.0, 40.0), w(listOf(500.0, 40.0), 200.0, listOf(72.0, 72.0), 1000.0))
        // The build-79 shape on a 430 pt phone (budget 430 x 0.78 less 2 x 14).
        val budget = ChatMarkdown.budget(430 * 0.78)
        assertEquals(307.4, budget, 0.001)
        assertEquals(listOf(108.0, 108.0, 90.0), w(listOf(110.0, 320.0, 90.0), 200.0, listOf(72.0, 72.0, 72.0), budget))
        assertEquals(listOf(110.0, 200.0, 90.0), w(listOf(110.0, 200.0, 90.0), 200.0, listOf(72.0, 72.0, 72.0), Double.POSITIVE_INFINITY))
        val word = w(listOf(110.0, 320.0, 90.0), 200.0, listOf(72.0, 150.0, 72.0), budget)
        assertTrue("a column is never narrowed past its longest word ($word)", word[1] == 150.0 && word.sum() <= budget)
        val six = w(List(5) { 200.0 } + 30.0, 200.0, List(6) { 72.0 }, 300.0)
        assertEquals(List(5) { 72.0 } + 30.0, six)
        assertTrue("past the floors the table is wider than the bubble, so it scrolls", six.sum() > 300)
        assertEquals(emptyList<Double>(), w(emptyList(), 200.0, emptyList(), 300.0))
        assertEquals(listOf(100.0, 100.0), w(listOf(300.0, 300.0), 200.0, emptyList(), 200.0))
        assertEquals(0.0, ChatMarkdown.budget(10.0), 0.0)
        // A level that is exactly a whole unit is kept, not lost to rounding down from just under it.
        var missed = 0
        for (b in 50..800) for (n in 2..6) {
            val out = ChatMarkdown.columnWidths(List(n) { 400.0 }, 400.0, emptyList(), b.toDouble())
            if (out[0] != kotlin.math.floor(b.toDouble() / n)) missed++
        }
        assertEquals("every column gets the highest whole width that fits (of 3755)", 0, missed)
    }

    @Test fun columnWidthsHoldForRandomTables() {
        var seed = 9696L
        fun next(n: Int): Double { seed = seed * 6364136223846793005L + 1442695040888963407L; return ((seed ushr 33) % n).toDouble() }
        var bad = 0
        repeat(500) {
            val cols = next(7).toInt() + 1
            val nat = List(cols) { next(400) }
            val fl = List(cols) { 40 + next(120) }
            val b = next(500) + 1
            val out = w(nat, 200.0, fl, b)
            val capped = nat.map { minOf(200.0, it) }
            val lows = capped.zip(fl) { c, f -> minOf(c, f) }
            if (out.size != cols) { bad++; return@repeat }
            if (out.zip(capped).any { it.first > it.second }) bad++
            if (out.zip(lows).any { it.first < it.second }) bad++
            val sum = out.sum()
            if (lows.sum() <= b && sum > b) bad++
            if (capped.sum() > b && lows.sum() <= b && sum < b - cols) bad++
        }
        assertEquals("500 random tables: never widened, never under a floor, fit when they can, narrowed no more than needed", 0, bad)
    }

    @Test fun columnFloorsAreTheLongestWordInItsStyle() {
        // A fixed-width stand-in for the font: ten units a character, eleven semibold, twelve bold, thirteen code.
        val per = mapOf(WordStyle.REGULAR to 10.0, WordStyle.SEMIBOLD to 11.0, WordStyle.STRONG to 12.0, WordStyle.CODE to 13.0)
        fun floors(d: Table, r: Table) = ChatMarkdown.columnFloors(d, r, { word, st -> word.length * (per[st] ?: 0.0) },
            floor = 72.0, wordCap = 120.0, inset = 8.0, slack = 2.0)
        fun tbl(h: List<String>, r: List<List<String>>) = Table(h, h.map { Align.UNSET }, r)
        val plain = tbl(listOf("Release", "What"), listOf(listOf("iPhone 79", "New chat list on by default")))
        assertEquals(listOf(95.0, 88.0), floors(plain, plain))
        assertEquals(listOf(72.0), floors(tbl(listOf("A"), listOf(listOf("a b"))), tbl(listOf("A"), listOf(listOf("a b")))))
        val cjk = tbl(listOf("Notes"), listOf(listOf("一二三四五六七八九十百千万億")))
        assertEquals(listOf(136.0), floors(cjk, cjk))
        val codeDrawn = tbl(listOf("Key"), listOf(listOf("config"))); val codeRaw = tbl(listOf("Key"), listOf(listOf("`config`")))
        assertEquals(listOf(96.0), floors(codeDrawn, codeRaw)); assertEquals(listOf(78.0), floors(codeDrawn, codeDrawn))
        assertEquals(listOf(114.0), floors(tbl(listOf("Who"), listOf(listOf("Angelica"))), tbl(listOf("Who"), listOf(listOf("**Angelica**")))))
        val ragged = tbl(listOf("A", "B"), listOf(listOf("only one")))
        assertEquals(2, floors(ragged, ragged).size)
        assertEquals(emptyList<Double>(), floors(tbl(emptyList(), emptyList()), tbl(emptyList(), emptyList())))
        // A no-break space separates words as the iPhone's isWhitespace does.
        assertEquals(listOf(72.0), floors(tbl(listOf("A"), listOf(listOf("ab cd"))), tbl(listOf("A"), listOf(listOf("ab cd")))))
        // So does U+0085 (next line), white space to Swift though not to Kotlin's isWhitespace: two ten-letter words, not one
        // twenty-letter word held at the cap (102 + 16, not 120 + 16).
        val nel = tbl(listOf("A"), listOf(listOf("abcdefghij\u0085abcdefghij")))
        assertEquals(listOf(118.0), floors(nel, nel))
    }

    @Test fun aLinkIsNamedByItsSite() {
        // The links sheet names each link by the site it opens, the address itself when it has none (tablelinks-8046).
        assertEquals("x.example", ChatMarkdown.linkHost("https://x.example/a/b"))
        assertEquals("mailto:a@b.example", ChatMarkdown.linkHost("mailto:a@b.example"))
        assertEquals("not a url", ChatMarkdown.linkHost("not a url"))
        // An underscore in the host (java.net.URI reads no host there): still named by its host (iteration 3 review).
        assertEquals("my_host.example.com", ChatMarkdown.linkHost("https://my_host.example.com/very/long/path"))
        // kosmos#12083: the port stays, as the iPhone names it (and LinkPreview's site line already does).
        assertEquals("my_host.example.com:8443", ChatMarkdown.linkHost("https://my_host.example.com:8443/x"))
        assertEquals("x.example:8443", ChatMarkdown.linkHost("https://user@x.example:8443/a"))
        assertEquals("::1", ChatMarkdown.linkHost("http://[::1]/a"))
        assertEquals("x.example:80", ChatMarkdown.linkHost("http://x.example:0080/a"))
        assertEquals(true, io.kosmos.app.board.Chat.isWebLink("https://my_host.example.com/report"))
        assertEquals(false, io.kosmos.app.board.Chat.isWebLink("ftp://my_host.example.com/report"))
        assertEquals(false, io.kosmos.app.board.Chat.isWebLink("https:///nohost"))
        // Round 8 review: characters java.net.URI refuses but the board links stay links.
        for (u in listOf("https://site.example/list?tags=a|b", "https://site.example/?ids[]=1", "https://s.example/a{b}^c",
            "https://s.example/100%", "HTTPS://S.EXAMPLE/x")) assertEquals(u, true, io.kosmos.app.board.Chat.isWebLink(u))
        for (u in listOf("https://s.example\\@evil.example/", "javascript:alert(1)", "evil://http://s.example/",
            "https://s.example/a b", "https://s.example/\u0007")) assertEquals(u, false, io.kosmos.app.board.Chat.isWebLink(u))
        assertEquals(1, io.kosmos.app.board.Chat.spans("see https://site.example/list?tags=a|b now")
            .count { it is io.kosmos.app.board.Chat.Span.Link })
        // Sixty links are sixty labels, numbered in order: none is dropped to fit an action limit.
        val many = (0 until 60).map { "https://x.example/$it" }
        val labels = ChatMarkdown.linkActionLabels(many)
        assertEquals(60, labels.size)
        assertEquals("Open link 60 to x.example", labels.last())
    }

    @Test fun aMessageIsReadOnceAndKeptByText() {
        // The iPhone's keptBlocks: reading a text again adds no reading, its pieces, spoken words and links alike.
        val text = "Kept " + System.nanoTime() + ":\n| A | B |\n|---|---|\n| [x](https://x.example/k) | 2 |"
        val before = ChatMarkdown.keptReadings
        val first = Triple(ChatMarkdown.blocks(text), ChatMarkdown.messageSpoken(text), ChatMarkdown.tableMessageLinks(text))
        val read = ChatMarkdown.keptReadings - before
        assertEquals(3, read)   // control: the first reading is counted (pieces, spoken words, links)
        val again = ChatMarkdown.keptReadings
        assertEquals(first, Triple(ChatMarkdown.blocks(text), ChatMarkdown.messageSpoken(text), ChatMarkdown.tableMessageLinks(text)))
        assertEquals(again, ChatMarkdown.keptReadings)
        assertEquals(listOf("https://x.example/k"), first.third)
        // A message with no pipe has no table and keeps nothing for its pieces or links.
        val plain = "no table " + System.nanoTime()
        val p0 = ChatMarkdown.keptReadings
        ChatMarkdown.blocks(plain); ChatMarkdown.tableMessageLinks(plain)
        assertEquals(p0, ChatMarkdown.keptReadings)
    }

    // MARK: italics (the audit's "no italics"), by the board's pjInline rules.

    @Test fun italicsAndUnderscoreBold() {
        assertEquals(listOf(Chat.Span.Text("a", italic = true), Chat.Span.Text(" and "), Chat.Span.Text("b", italic = true),
            Chat.Span.Text(" and "), Chat.Span.Text("c", bold = true)), Chat.spans("*a* and _b_ and __c__"))
        // Inside a word, or a sum, the marks are characters (pjInline's word rules).
        assertEquals(listOf(Chat.Span.Text("snake_case_name and 2*3*4 and a*b")), Chat.spans("snake_case_name and 2*3*4 and a*b"))
        // A bold run is bold, not italic around stars; an address keeps its underscores.
        assertEquals(listOf(Chat.Span.Text("Done", bold = true)), Chat.spans("**Done**"))
        assertEquals(listOf(Chat.Span.Text("see "), Chat.Span.Link("https://x.example/a_b_c", "https://x.example/a_b_c")),
            Chat.spans("see https://x.example/a_b_c"))
        assertEquals(listOf(Chat.Span.Text("it is "), Chat.Span.Text("very", italic = true), Chat.Span.Text(".")), Chat.spans("it is *very*."))
        // Word characters are the board's (JavaScript's ASCII \w), the same on the phone as here: an accented letter or
        // a CJK character before the mark is not a word character, so the italics hold.
        assertEquals(listOf(Chat.Span.Text("caf\u00E9"), Chat.Span.Text("x", italic = true)), Chat.spans("caf\u00E9_x_"))
        assertEquals(listOf(Chat.Span.Text("\u65E5\u672C"), Chat.Span.Text("x", italic = true)), Chat.spans("\u65E5\u672C*x*"))
        // An italic around a bold run, as the board draws it (bold first, italics around).
        assertEquals(listOf(Chat.Span.Text("both", bold = true, italic = true)), Chat.spans("***both***"))
        assertEquals(listOf(Chat.Span.Text("a ", italic = true), Chat.Span.Text("b", bold = true, italic = true), Chat.Span.Text(" c", italic = true)),
            Chat.spans("*a **b** c*"))
        assertEquals(listOf(Chat.Span.Text("a ", italic = true), Chat.Span.Text("b", bold = true, italic = true), Chat.Span.Text(" c", italic = true)),
            Chat.spans("_a __b__ c_"))
        assertEquals(listOf(Chat.Span.Text("see ", bold = true), Chat.Span.Link("https://x.example/b", "https://x.example/b")), Chat.spans("**see https://x.example/b**"))
        // A link inside the marks stays a link, as on the board (links first, emphasis around them).
        assertEquals(listOf(Chat.Span.Text("see ", italic = true), Chat.Span.Link("https://x.example/a", "https://x.example/a")),
            Chat.spans("*see https://x.example/a*"))
        assertEquals(listOf(Chat.Span.Link("the docs", "https://x.example/d"), Chat.Span.Text(" now", bold = true)),
            Chat.spans("__[the docs](https://x.example/d) now__"))
        // A star or underscore inside code never closes an italic opened before it: the code stays code (round 9).
        assertEquals(listOf(Chat.Span.Text("* run "), Chat.Span.Text("rm *.tmp", code = true), Chat.Span.Text(" now")),
            Chat.spans("* run `rm *.tmp` now"))
        assertEquals(listOf(Chat.Span.Text("_x "), Chat.Span.Text("a_b_c", code = true)), Chat.spans("_x `a_b_c`"))
        // Control: an italic around a code span is italic, the code inside it code.
        assertEquals(listOf(Chat.Span.Text("a ", italic = true), Chat.Span.Text("b", code = true, italic = true), Chat.Span.Text(" c", italic = true)),
            Chat.spans("*a `b` c*"))
        // A long line that opens a star or underscore and never closes it reads as typed, without the matcher walking
        // it a character at a time (a message holds 10,000 characters; round 10).
        val long = "x ".repeat(5_000)
        assertEquals(listOf(Chat.Span.Text("* " + long)), Chat.spans("* " + long))
        assertEquals(listOf(Chat.Span.Text("_" + long)), Chat.spans("_" + long))
        // Control: a single star or underscore with no partner stays as typed.
        assertEquals(listOf(Chat.Span.Text("5 * 3 and _x")), Chat.spans("5 * 3 and _x"))
    }

    /** Review 3: an unclosed mark followed by thousands of backticks or code spans (a message holds 10,000
     *  characters) reads as typed instead of overflowing the matcher's stack, in every emphasis arm. */
    @Test fun emphasisOverManyBackticksDoesNotOverflow() {
        for (mark in listOf("**", "__", "~~", "*", "_")) {
            for (tail in listOf("`".repeat(9_000), "`a` ".repeat(2_400), "`a`".repeat(3_000))) {
                val typed = mark + " " + tail
                // The rule itself, past the fallback in spans (which would read an overflow as plain text and pass).
                Chat.inlineMatches(typed)
                val all = Chat.spans(typed)
                val read = all.filterIsInstance<Chat.Span.Text>()
                assertEquals("only text runs", all.size, read.size)
                // The mark stays as typed, and nothing is emphasised.
                assertTrue(read.first().text.startsWith(mark + " "))
                assertTrue(read.none { it.bold || it.italic || it.strike })
                // The code spans are still code (the fallback would have none).
                if (tail.contains("a")) assertTrue("$mark over code spans keeps the code", read.any { it.code })
            }
        }
        // Closed, the same run is emphasis around all of it, in every arm.
        for ((mark, emphasised) in listOf<Pair<String, (Chat.Span.Text) -> Boolean>>(
            "**" to { it.bold }, "__" to { it.bold }, "~~" to { it.strike }, "*" to { it.italic }, "_" to { it.italic })) {
            val typed = mark + "x " + "`a` ".repeat(2_400) + "x" + mark
            Chat.inlineMatches(typed)
            val closed = Chat.spans(typed)
            assertTrue("$mark closed over 2,400 code spans", closed.all { emphasised(it as Chat.Span.Text) })
        }
    }

    /** Sonya Blade's second read (#8046): bold, `__` and strike take a code span whole, as the italics do, so code that
     *  holds the same mark keeps the emphasis around it instead of leaving the marks on screen. */
    @Test fun boldAndStrikeHoldCodeThatHoldsTheirMark() {
        assertEquals(listOf(Chat.Span.Text("Run ", bold = true), Chat.Span.Text("rm *.tmp", code = true, bold = true), Chat.Span.Text(" first", bold = true)),
            Chat.spans("**Run `rm *.tmp` first**"))
        assertEquals(listOf(Chat.Span.Text("use ", bold = true), Chat.Span.Text("my_var", code = true, bold = true), Chat.Span.Text(" now", bold = true)),
            Chat.spans("__use `my_var` now__"))
        assertEquals(listOf(Chat.Span.Text("old ", strike = true), Chat.Span.Text("a~b", code = true, strike = true)),
            Chat.spans("~~old `a~b`~~"))
        // Control: code with no mark inside was bold around it before this change too.
        assertEquals(listOf(Chat.Span.Text("see ", bold = true), Chat.Span.Text("snake_case", code = true, bold = true)),
            Chat.spans("**see `snake_case`**"))
        // A backtick with no partner is plain, so the bold still closes around it.
        assertEquals(listOf(Chat.Span.Text("it`s", bold = true)), Chat.spans("**it`s**"))
        // Two backticks side by side open no code (the board's code needs text between), so the marks still close.
        assertEquals(listOf(Chat.Span.Text("it``s", bold = true)), Chat.spans("**it``s**"))
        assertEquals(listOf(Chat.Span.Text("a `` b", strike = true)), Chat.spans("~~a `` b~~"))
        // The board's code rule then pairs the second and third backticks (a one-space code span), and so does this.
        assertEquals(listOf(Chat.Span.Text("x `", bold = true), Chat.Span.Text(" ", code = true, bold = true), Chat.Span.Text("y` z", bold = true)),
            Chat.spans("**x `` `y` z**"))
        // A backtick with a partner opens code, and the bold does not close inside it: the code stays code.
        assertEquals(listOf(Chat.Span.Text("**a "), Chat.Span.Text("b** c", code = true)), Chat.spans("**a `b** c`"))
        // The italics read a lone backtick as the board does, too: plain text inside the italic.
        assertEquals(listOf(Chat.Span.Text("it`s", italic = true)), Chat.spans("*it`s*"))
        assertEquals(listOf(Chat.Span.Text("it``s", italic = true)), Chat.spans("_it``s_"))
        // A bold nested in an italic holds code that holds its mark, as the board draws it (code first, then bold, then
        // italics), so no mark is left on screen.
        assertEquals(listOf(Chat.Span.Text("a ", italic = true), Chat.Span.Text("b ", bold = true, italic = true),
            Chat.Span.Text("c*d", code = true, bold = true, italic = true), Chat.Span.Text(" e", bold = true, italic = true),
            Chat.Span.Text(" f", italic = true)), Chat.spans("*a **b `c*d` e** f*"))
        assertEquals(listOf(Chat.Span.Text("a ", italic = true), Chat.Span.Text("b ", bold = true, italic = true),
            Chat.Span.Text("x_y", code = true, bold = true, italic = true), Chat.Span.Text(" c", bold = true, italic = true),
            Chat.Span.Text(" d", italic = true)), Chat.spans("_a __b `x_y` c__ d_"))
        // Control: plain bold and strike are unchanged.
        assertEquals(listOf(Chat.Span.Text("x", bold = true), Chat.Span.Text(" "), Chat.Span.Text("y", strike = true)), Chat.spans("**x** ~~y~~"))
        // A long line that opens ** and never closes it reads as typed.
        val long = "x ".repeat(5_000)
        assertEquals(listOf(Chat.Span.Text("** " + long)), Chat.spans("** " + long))
        assertEquals(listOf(Chat.Span.Text("~~ " + long)), Chat.spans("~~ " + long))
    }

    /** Round 9 review: kept readings can be let go, and are read again when next asked for. */
    @Test fun keptReadingsAreForgottenAndReadAgain() {
        val text = "| a | b |\n|---|---|\n| 1 | 2 |\nforget-test-" + System.nanoTime()
        ChatMarkdown.blocks(text)
        val after = ChatMarkdown.keptReadings
        ChatMarkdown.blocks(text)
        assertEquals("kept: no new reading", after, ChatMarkdown.keptReadings)
        ChatMarkdown.forget()
        ChatMarkdown.blocks(text)
        assertEquals("forgotten: read again", after + 1, ChatMarkdown.keptReadings)
    }

    /** Post-cap review: the trim levels that drop pictures let the kept readings go; a short trip away does not. */
    @Test fun keptReadingsGoOnTheSameTrimLevelsAsPictures() {
        val text = "| a | b |\n|---|---|\n| 1 | 2 |\ntrim-test-" + System.nanoTime()
        ChatMarkdown.blocks(text)
        val after = ChatMarkdown.keptReadings
        assertEquals("UI_HIDDEN (20) keeps them", false, ChatMarkdown.trimmed(20))
        ChatMarkdown.blocks(text)
        assertEquals("kept", after, ChatMarkdown.keptReadings)
        assertEquals("BACKGROUND (40) lets them go", true, ChatMarkdown.trimmed(40))
        ChatMarkdown.blocks(text)
        assertEquals("read again", after + 1, ChatMarkdown.keptReadings)
    }
}
