package io.kosmos.app.board

/**
 * kosmos#8046 audit item 8 (emoji half): the emoji button in the message box and its panel, and More in the reactions
 * menu (the iPhone's kosmos#7268 ComposerExtras and ChatView's More). Pure, so the JVM tests pin it; the panel and the
 * button are drawn in chat/EmojiPanel.kt. Wording is the iPhone's (the board's aria-labels).
 */
object ChatEmoji {
    /** The board's PJ_EMOJI (web/index.html, #3744), the same 80 in the same order (ComposerExtras.emoji); a JVM test
     *  reads web/index.html and checks they stay equal. */
    val all: List<String> = listOf(
        "😀", "😄", "😁", "😅", "😂", "🙂", "😉", "😊", "😍", "😘", "😎", "🤔", "😐", "😴", "😇", "🤗",
        "🙃", "😢", "😭", "😤", "😠", "😳", "🤯", "😱", "🥳", "🤩", "😏", "🙄", "😬", "🤨", "😮", "😲",
        "👍", "👎", "👏", "🙌", "🙏", "👌", "🤝", "💪", "👀", "🫡", "🤙", "✌️", "🫶", "👋", "🤞", "🤦",
        "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "💯", "🔥", "✨", "⭐", "🎉", "🚀", "✅", "❌", "⚠️",
        "💡", "📌", "📝", "🐛", "🔧", "🔒", "⏳", "📈", "☕", "🎯", "🧠", "🍕", "🐢", "🎈", "📎", "🗂️",
    )

    /** How many to a row in the panel and in More, as the iPhone's and the board's grids. */
    const val perRow = 8

    /** The board's pjEmojiInsert: the glyph replaces the selection (or goes in at the cursor) and the cursor lands after
     *  it. [start] and [end] are in UTF-16 units, as the board's selectionStart/End and Compose's TextRange are (the
     *  iPhone counts Characters). A surrogate pair is never split; a cursor inside a longer cluster (an emoji and its
     *  variation selector, a skin tone, a joined sequence) is not moved, as the board does not either, and the box's own
     *  taps and arrows land on cluster edges. Out of range or reversed, they are brought into it; with
     *  no cursor known, pass the text's length for both. Returns the new text and the cursor. */
    fun insert(glyph: String, text: String, start: Int, end: Int): Pair<String, Int> {
        val lo = minOf(maxOf(minOf(start, end), 0), text.length)
        val hi = minOf(maxOf(maxOf(start, end), lo), text.length)
        // Never split a surrogate pair. A selection's start inside one moves to its start and its end past its end, so the
        // character is taken whole; a bare cursor inside one moves to its start, so the character is kept.
        fun inside(i: Int) = i in 1 until text.length && Character.isLowSurrogate(text[i]) && Character.isHighSurrogate(text[i - 1])
        val a = if (inside(lo)) lo - 1 else lo
        val b = if (lo == hi) a else if (inside(hi)) hi + 1 else hi
        return Pair(text.substring(0, a) + glyph + text.substring(b), a + glyph.length)
    }

    /** Where a pick goes in the box's words [now] (ChatView's emojiInsert at the CursorField's selection): the box's own
     *  selection while the box still holds those words, the one [kept] when the panel opened taking its place (the box
     *  losing focus collapses its selection), and the end when the words changed from outside meanwhile (a send emptied
     *  the box, a restore), since an old place in other words means nothing. Returns (start, end) in UTF-16 units. */
    fun pickAt(now: String, fieldText: String, fieldStart: Int, fieldEnd: Int, kept: Pair<Int, Int>?): Pair<Int, Int> =
        if (fieldText != now) Pair(now.length, now.length) else kept ?: Pair(fieldStart, fieldEnd)

    /** TalkBack's words for the button, as the iPhone's (the board's aria-label). */
    const val buttonLabel = "Add an emoji"
    const val keyboardLabel = "Back to the keyboard"
    /** The iPhone's hint ("Shows emoji in place of the keyboard") as TalkBack says it, after "double-tap to" (Android's
     *  click label is a verb phrase). */
    const val buttonClickLabel = "show emoji in place of the keyboard"
    /** The panel's name (the board's aria-label). */
    const val panelLabel = "Pick an emoji"
    /** More, at the end of the reactions menu's quick row (the iPhone's sheet): its TalkBack name, also the bubble's
     *  action, and the sheet's title and Done. */
    const val moreLabel = "More reactions"
    const val moreTitle = "Reactions"
    const val done = "Done"

    /** TalkBack's words for a reaction offered to the person, as Android's quick row says them (the iPhone's sheet says
     *  "Remove" and the emoji, without "your"). */
    fun reactSpoken(emoji: String, mine: Boolean): String = if (mine) "Remove your $emoji" else "React with $emoji"
}
