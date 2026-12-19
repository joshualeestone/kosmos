package io.kosmos.app.chat

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * kosmos#11485: the chat's bell, what it shows and what a press does. [muted] is the level shown (held while a save is in
 * the air, Agents.isMuted); [saving] while one is; [note] the last save that did not do what was asked, for this agent.
 */
class ChatMute(
    val muted: Boolean,
    val saving: Boolean,
    val note: String?,
    val onToggle: () -> Unit,
    val onDismissNote: () -> Unit,
)

/** What the bell does when pressed, as the iPhone's menu item and the desktop's bell title say it. */
internal fun muteAction(muted: Boolean): String = if (muted) "Unmute notifications" else "Mute notifications"

/**
 * The bell in the chat's top bar, before the magnifier: Android's chat header has no "..." menu (the iPhone's place for
 * it), and the desktop's control is a bell in the same header. Pressable while a save is in the air, as the iPhone's
 * item is: the press is then ignored (AgentsPoller.toggleMute).
 */
@Composable
internal fun MuteButton(p: ChatPalette, mute: ChatMute) {
    val action = muteAction(mute.muted)
    Box(
        Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = action, onClick = mute.onToggle)
            .semantics {
                // The thing and its state, so TalkBack does not say the action twice ("Mute notifications, double tap
                // to Mute notifications"); the action is the click label.
                contentDescription = "Notifications"
                stateDescription = (if (mute.muted) "Muted" else "On") + (if (mute.saving) ", saving" else "")
            },
        contentAlignment = Alignment.Center,
    ) {
        // Drawn, not a font glyph, as the magnifier is: no icon set is bundled.
        Canvas(Modifier.size(20.dp)) { drawBell(p.secondary, slashed = mute.muted) }
    }
}

/** The note under the top bar: said by TalkBack as it appears, put away by a tap. */
@Composable
internal fun MuteNoteLine(words: String, p: ChatPalette, onDismiss: () -> Unit) {
    Text(
        words, color = p.primary, fontSize = 13.sp,
        modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)
            .heightIn(min = 48.dp)
            .background(p.banner, RoundedCornerShape(10.dp))
            .clickable(onClickLabel = "Dismiss", role = Role.Button, onClick = onDismiss)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .wrapContentHeight(Alignment.CenterVertically),
    )
}

/**
 * A bell outline, and a slash across it when [slashed] (muted). Shared with the Agents list's mark after a muted agent's
 * name (AgentsScreen), so the two read as one thing.
 */
internal fun DrawScope.drawBell(color: Color, slashed: Boolean) {
    val w = size.width
    val h = size.height
    val stroke = (w / 10f).coerceAtLeast(1.dp.toPx())
    val dome = Path().apply {
        moveTo(0.16f * w, 0.74f * h)
        lineTo(0.26f * w, 0.62f * h)
        lineTo(0.26f * w, 0.44f * h)
        cubicTo(0.26f * w, 0.08f * h, 0.74f * w, 0.08f * h, 0.74f * w, 0.44f * h)
        lineTo(0.74f * w, 0.62f * h)
        lineTo(0.84f * w, 0.74f * h)
        close()
    }
    drawPath(dome, color, style = Stroke(stroke, cap = StrokeCap.Round, join = StrokeJoin.Round))
    drawLine(color, Offset(0.42f * w, 0.88f * h), Offset(0.58f * w, 0.88f * h), strokeWidth = stroke, cap = StrokeCap.Round)
    if (slashed) drawLine(color, Offset(0.12f * w, 0.1f * h), Offset(0.88f * w, 0.92f * h), strokeWidth = stroke, cap = StrokeCap.Round)
}
