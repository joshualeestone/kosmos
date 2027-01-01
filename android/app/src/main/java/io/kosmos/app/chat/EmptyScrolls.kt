package io.kosmos.app.chat

import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsConfiguration
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.semantics

/**
 * kosmos#12087: a vertical list or scrolling box answers "no" to an accessibility request to scroll by nothing. TalkBack
 * asks for an item at its edge to be shown in full before it moves its focus there. For a message with both ends out of
 * view Compose turns that into a scroll by 0, and the list answers that it scrolled; with that answer TalkBack never moved
 * its focus to the message (measured, TalkBack 15). An item already in full view also asks for 0. Every other request goes
 * to the list's own action, unchanged.
 */
internal fun Modifier.noEmptyScrolls(): Modifier = semantics {
    // The list's own semantics are already in this configuration: an outer modifier's are applied after an inner one's.
    val own = (this as? SemanticsConfiguration)?.getOrNull(SemanticsActions.ScrollBy)?.action ?: return@semantics
    scrollBy { x, y -> y != 0f && own(x, y) }
}
