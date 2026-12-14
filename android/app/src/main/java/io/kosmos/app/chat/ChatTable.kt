package io.kosmos.app.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.kosmos.app.board.ChatMarkdown
import kotlin.math.ceil

/**
 * kosmos#8046 slice H: a table inside a bubble (the iPhone's MessageTableView and TableCellsLayout, with kosmos#9696's
 * column fitting, ChatView.swift on main). Each column is as wide as its widest cell, capped at 200 dp times the text
 * size, and cells wrap inside that; when those widths are more than [budget], the wider columns are narrowed to one
 * common level (ChatMarkdown.columnWidths), none under its longest word or 72 dp times the text size. Each row is as tall
 * as its tallest cell at those widths. The budget is an estimate from the screen (the bubble's widest less its inset),
 * never the width a layout pass offers, so the table's size depends only on its cells. A table wider than the bubble
 * scrolls sideways inside it; a narrower one takes its own width.
 *
 * It says nothing to TalkBack itself: the bubble around it is one item that reads each table as its rows
 * (ChatMarkdown.messageSpoken: "Table: <headers>", then each row as "<header>: <cell>"), never pipe by pipe, and offers
 * its links as actions, as the iPhone's bubble does. Used anywhere else, it would need a label of its own.
 */
@Composable
internal fun MessageTable(t: ChatMarkdown.Table, p: ChatPalette, budget: Dp, cellText: (String) -> AnnotatedString) {
    val density = LocalDensity.current
    val scale = density.fontScale
    // Each cell is read once; its drawing and its spoken words come from that reading.
    val head = remember(t, cellText) { t.header.map(cellText) }
    val rows = remember(t, cellText) { t.rows.map { r -> r.map(cellText) } }
    val drawn = remember(head, rows) { ChatMarkdown.Table(head.map { it.text }, t.aligns, rows.map { r -> r.map { it.text } }) }
    val measurer = rememberTextMeasurer()
    val capDp = 200.0 * scale
    // The words' floors, measured in the style the cells are drawn in: Text's own (LocalTextStyle, Material's body with
    // its 0.5 sp letter spacing) at 16 sp, regular, the header's semibold, bold and code. Measured in a plain style they
    // came out a letter short and a word split across lines (the first device run: "Sectio n", "Tuesda y").
    val drawnStyle = LocalTextStyle.current.merge(TextStyle(fontSize = 16.sp, lineHeight = 21.sp))
    val floors = remember(t, drawn, scale, density.density, drawnStyle) {
        keptFloors(FloorsKey(t, drawn, scale, density.density, drawnStyle)) { readFloors(t, drawn, drawnStyle, measurer, scale, density.density.toDouble(), capDp) }
    }
    val border = p.primary.copy(alpha = 0.18f)
    // The iPhone's Palette.ringTrack, behind the header's cells.
    val headGround = if (p.dark) Color(0xFFF5F5F4).copy(alpha = 0.14f) else Color(0xFF14161A).copy(alpha = 0.10f)
    @Composable
    fun Cell(text: AnnotatedString, column: Int, header: Boolean) {
        val align = t.aligns.getOrNull(column) ?: ChatMarkdown.Align.UNSET
        Text(text, color = p.primary, fontSize = 16.sp, lineHeight = 21.sp,
            fontWeight = if (header) FontWeight.SemiBold else null,
            textAlign = when (align) { ChatMarkdown.Align.RIGHT -> TextAlign.End; ChatMarkdown.Align.CENTER -> TextAlign.Center; else -> TextAlign.Start },
            modifier = Modifier.background(if (header) headGround else Color.Transparent).border(0.5.dp, border)
                .padding(horizontal = cellInset.dp, vertical = 6.dp))
    }
    val columns = maxOf(1, head.size)
    Layout(
        content = {
            head.forEachIndexed { k, c -> Cell(c, k, header = true) }
            rows.forEach { r -> r.forEachIndexed { k, c -> Cell(c, k, header = false) } }
        },
        modifier = Modifier.horizontalScroll(rememberScrollState()),
    ) { cells, _ ->
        // The offered width is never read: the size depends only on the cells, the text size and the budget.
        val px = density.density.toDouble()
        val natural = DoubleArray(columns)
        // One pixel over each cell's own width: a cell laid out at exactly its intrinsic width can wrap its last word (the
        // padding's dp is rounded to pixels once for the intrinsic and per side for the layout). Measured on the first
        // device run: "Section" and "Tuesday" split at their columns' natural widths, 72.8 and 77.0 dp, never narrowed.
        cells.forEachIndexed { i, c -> natural[i % columns] = maxOf(natural[i % columns], c.maxIntrinsicWidth(Constraints.Infinity) + 1.0) }
        val widths = ChatMarkdown.columnWidths(natural.toList(), capDp * px, floors.map { it * px }, budget.value * px)
            .map { kotlin.math.floor(it).toInt() }
        val rowCount = (cells.size + columns - 1) / columns
        val heights = IntArray(rowCount)
        cells.forEachIndexed { i, c -> heights[i / columns] = maxOf(heights[i / columns], c.minIntrinsicHeight(widths[i % columns])) }
        val placed = cells.mapIndexed { i, c -> c.measure(Constraints.fixed(widths[i % columns], heights[i / columns])) }
        layout(widths.sum(), heights.sum()) {
            var y = 0
            for (r in 0 until rowCount) {
                var x = 0
                for (k in 0 until columns) {
                    val i = r * columns + k
                    if (i >= placed.size) break
                    placed[i].place(x, y)
                    x += widths[k]
                }
                y += heights[r]
            }
        }
    }
}

/** A cell's space on each side of its words, in dp (the iPhone's cellInset). */
private const val cellInset = 8

/** A table's column floors, kept across the row leaving the list and coming back, as the iPhone keeps them (keptFloors,
 *  kosmos#9639): each word is measured in up to three styles, the costliest part of a table. Keyed on everything they
 *  depend on; the 64 most recently used are kept. Composition reads it from one thread, the lock is for safety only. */
private data class FloorsKey(val raw: ChatMarkdown.Table, val drawn: ChatMarkdown.Table, val scale: Float, val density: Float, val style: TextStyle)
private val keptFloorsMap = object : LinkedHashMap<FloorsKey, List<Double>>(16, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<FloorsKey, List<Double>>?) = size > 64
}
private fun keptFloors(k: FloorsKey, read: () -> List<Double>): List<Double> =
    synchronized(keptFloorsMap) { keptFloorsMap[k] } ?: read().also { synchronized(keptFloorsMap) { keptFloorsMap[k] = it } }

private fun readFloors(t: ChatMarkdown.Table, drawn: ChatMarkdown.Table, drawnStyle: TextStyle,
                       measurer: androidx.compose.ui.text.TextMeasurer, scale: Float, px: Double, capDp: Double): List<Double> {
    val base = drawnStyle
    val styles = mapOf(
        ChatMarkdown.WordStyle.REGULAR to base,
        ChatMarkdown.WordStyle.SEMIBOLD to base.copy(fontWeight = FontWeight.SemiBold),
        // Italic words are measured upright: their advances are within the 2 dp slack and the one pixel (as on the
        // iPhone, which does not measure italics either).
        // Bold is drawn SemiBold here (messageText), so it is measured SemiBold too (the iPhone draws it bold).
        ChatMarkdown.WordStyle.STRONG to base.copy(fontWeight = FontWeight.SemiBold),
        ChatMarkdown.WordStyle.CODE to base.copy(fontFamily = FontFamily.Monospace),
    )
    return ChatMarkdown.columnFloors(drawn, t, measure = { word, st ->
        ceil(measurer.measure(word, styles[st] ?: base, softWrap = false).size.width / px)
    }, floor = 72.0 * scale, wordCap = capDp * 0.6, inset = cellInset.toDouble(), slack = 2.0)
}
