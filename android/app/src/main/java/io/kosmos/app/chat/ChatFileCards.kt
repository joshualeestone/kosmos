package io.kosmos.app.chat

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.board.ChatFiles.CardState

/**
 * kosmos#8046 slice E1: a row's files as cards, one per file, in the sender's colour (the iPhone's FilesBubble and
 * FileCard, ChatFiles.swift). A tap opens the file on the phone (ChatFileOpener); while one is on its way the others are
 * drawn off and a tap does nothing; a web page or markup file says to open it on the computer and takes no tap.
 * A symbol stands in for the iPhone's picture of an image or a PDF (a follow-up).
 */
@Composable
internal fun FileCards(
    files: List<ChatFiles.Attachment>, opener: ChatFileOpener, mine: Boolean, p: ChatPalette, maxWidth: Dp,
    /** The message menu's actions for TalkBack on every card (the reactions and Reply, Chat.cardItems; Copy text stays on
     *  the words bubble): each card stays its own button that opens its own file, so the menu is reached from whichever
     *  card has focus. */
    menuActions: List<CustomAccessibilityAction> = emptyList(),
    /** What TalkBack says first on the first card, for a row with no words drawn: who sent the files and when
     *  (Chat.filesRowSpoken). Null when the words bubble says it. */
    lead: String? = null,
) {
    val states by opener.states.collectAsState()
    val notes by opener.notes.collectAsState()
    val busy = !ChatFiles.mayOpen(states)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        // Every entry draws, so a row that names one file twice still draws two cards.
        files.forEachIndexed { i, f ->
            val state = states[f.id] ?: CardState.READY
            FileCard(lead = if (i == 0) lead else null,
                file = f, state = state, note = notes[f.id], here = opener.opensHere(f),
                waiting = busy && state != CardState.LOADING, mine = mine, p = p, maxWidth = maxWidth,
                open = { opener.open(f) }, menuActions = menuActions,
            )
        }
    }
}

/** The short word on a card's square, for its kind (the iPhone's Board.fileSymbol stands a picture there). */
internal fun cardBadge(a: ChatFiles.Attachment): String {
    val ext = a.name.substringAfterLast('.', "").uppercase(java.util.Locale.ROOT)
    return when {
        a.kind == "pdf" -> "PDF"
        ext.length in 1..4 && ext.all { it.isLetterOrDigit() } -> ext
        a.kind == "image" -> "IMG"
        a.kind == "text" -> "TXT"
        else -> "FILE"
    }
}

@Composable
private fun FileCard(
    file: ChatFiles.Attachment, state: CardState, note: String?, here: Boolean, waiting: Boolean, mine: Boolean,
    p: ChatPalette, maxWidth: Dp, open: () -> Unit, menuActions: List<CustomAccessibilityAction> = emptyList(),
    lead: String? = null,
) {
    val meta = ChatFiles.attachmentMeta(file)
    val under = when {
        !here -> ChatFiles.onComputerLine
        state == CardState.LOADING -> "Opening…"
        else -> note
    }
    val shape = RoundedCornerShape(14.dp)
    val tappable = here && !waiting && state != CardState.LOADING
    val dimmed = waiting && here   // a card that takes no tap anyway is not drawn off
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        modifier = Modifier.widthIn(max = maxWidth).heightIn(min = 56.dp).clip(shape)
            .alpha(if (dimmed) 0.5f else 1f)   // first, so the whole card fades, bubble and border too
            .background(if (mine) p.personBubble else p.agentBubble)
            .border(0.5.dp, p.separator, shape)
            .then(if (tappable) Modifier.clickable(role = Role.Button, onClickLabel = "Open", onClick = open) else Modifier)
            // Cleared and set, so TalkBack reads the card once as one item, tappable or not.
            .clearAndSetSemantics {
                // The tap is set here as well, so clearing the card's semantics never drops it.
                if (tappable) { role = Role.Button; onClick(label = "Open") { open(); true } }
                contentDescription = (lead?.let { it.trimEnd().removeSuffix(".") + ". " } ?: "") + file.name + ", " + meta
                under?.let { stateDescription = it }
                // Set inside the cleared semantics, so clearing never drops them.
                if (menuActions.isNotEmpty()) customActions = menuActions
            }
            .padding(horizontal = 12.dp, vertical = 8.dp),
    ) {
        Box(
            contentAlignment = Alignment.Center,
            modifier = Modifier.size(40.dp).clip(RoundedCornerShape(8.dp)).background(p.card).border(0.5.dp, p.separator, RoundedCornerShape(8.dp)),
        ) { Text(cardBadge(file), color = p.secondary, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1) }
        Column {
            Text(file.name, color = p.primary, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(meta, color = if (file.incomplete) p.danger else p.secondary, fontSize = 12.sp, maxLines = 2)
            under?.let { Text(it, color = if (state == CardState.FAILED) p.danger else p.secondary, fontSize = 12.sp, modifier = Modifier.padding(top = 2.dp)) }
        }
    }
}
