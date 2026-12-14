package io.kosmos.app.chat

import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import io.kosmos.app.board.Chat

/**
 * kosmos#8046: a way-through button's line as drawn (MessageRow), kept apart from Chat's row logic, which has no
 * Compose in it: the words with the agent's name in [nameStyle] where Chat.wayThroughNameAt finds it (the iPhone's
 * wayText), then a space and Chat.opensElsewhereMark. Pure, so ChatWayThroughTest checks its text and span.
 */
object WayThroughText {
    fun drawn(way: Chat.WayThrough, line: String, name: String, nameStyle: SpanStyle): AnnotatedString = buildAnnotatedString {
        val at = Chat.wayThroughNameAt(way, line, name)
        if (at == null) append(line) else {
            append(line.substring(0, at.first))
            withStyle(nameStyle) { append(line.substring(at)) }
            append(line.substring(at.last + 1))
        }
        append(" " + Chat.opensElsewhereMark)
    }
}
