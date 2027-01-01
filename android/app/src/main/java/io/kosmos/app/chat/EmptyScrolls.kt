package io.kosmos.app.chat

import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsConfiguration
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.semantics
import kotlin.math.abs

/**
 * kosmos#12087: a vertical list or scrolling box answers "no" to an accessibility request to scroll by nothing. TalkBack
 * asks for an item at its edge to be shown in full before it moves its focus there. For a message with both ends out of
 * view Compose turns that into a scroll by 0, and the list answers that it scrolled; with that answer TalkBack never moved
 * its focus to the message (measured, TalkBack 15). An item already in full view also asks for 0.
 *
 * kosmos#12091: with one end of such a message in view Compose asks for a small scroll instead, which cannot show it in
 * full either, and TalkBack again left its focus where it was. So for a [list], a scroll after which one item still covers
 * all of it is made, and answered "no". It is made, not refused: a file card cut off at the edge, in the same tall item,
 * asks the same way and has to come into view. Every other request goes to the list's own action, unchanged.
 */
internal fun Modifier.noEmptyScrolls(list: LazyListState? = null): Modifier = semantics {
    // The list's own semantics are already in this configuration: an outer modifier's are applied after an inner one's.
    val own = (this as? SemanticsConfiguration)?.getOrNull(SemanticsActions.ScrollBy)?.action ?: return@semantics
    scrollBy { x, y ->
        if (y == 0f) return@scrollBy false
        // Asked before the scroll, which moves the items it reads.
        val covered = list?.coveredAfter(y) == true
        own(x, y) && !covered
    }
}

/**
 * Whether one item covers the whole list after a scroll by [y]. Never for a page scroll, which accessibility services ask for
 * with the same action and which has to be claimed: Compose 1.7.3 makes it exactly the list's height less its content padding.
 */
private fun LazyListState.coveredAfter(y: Float): Boolean {
    val info = layoutInfo
    val page = info.viewportSize.height - info.beforeContentPadding - info.afterContentPadding
    if (abs(y) == page.toFloat()) return false
    // One pixel of room: the request is a fraction of a pixel, the items are whole ones.
    return info.visibleItemsInfo.any {
        it.offset - y <= info.viewportStartOffset + 1 && it.offset + it.size - y >= info.viewportEndOffset - 1
    }
}
