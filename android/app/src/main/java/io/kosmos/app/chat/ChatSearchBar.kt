package io.kosmos.app.chat

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.kosmos.app.board.ChatSearch

/** The magnifier in the chat's top bar (ChatView's toolbar button): opens the search row, or puts the cursor back in it. */
@Composable
internal fun SearchButton(p: ChatPalette, onSearch: () -> Unit) {
    Box(
        Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = ChatSearch.searchAction, onClick = onSearch)
            .semantics { contentDescription = ChatSearch.searchAction },
        contentAlignment = Alignment.Center,
    ) {
        // A magnifier drawn, not a font glyph: no icon set is bundled, and a glyph's look depends on the phone's fonts.
        Canvas(Modifier.size(20.dp)) {
            val stroke = 2.dp.toPx()
            val r = size.minDimension * 0.32f
            val c = Offset(r + stroke, r + stroke)
            drawCircle(p.secondary, radius = r, center = c, style = Stroke(stroke))
            val from = c + Offset(r * 0.72f, r * 0.72f)
            drawLine(p.secondary, from, Offset(size.width - stroke / 2, size.height - stroke / 2), strokeWidth = stroke, cap = StrokeCap.Round)
        }
    }
}

/**
 * kosmos#8046 audit item 7: the search row under the top bar (ChatView's searchBar, Mona Lisa's #7089 design). It shows
 * while the magnifier opened it or while it holds words, so a search that is on is never out of sight. [focusNonce] asks
 * for the cursor each time it changes (each press of the magnifier). Leaving an empty field puts the row away; one with
 * words stays. The cross clears the words and puts it away.
 */
@Composable
internal fun ChatSearchBar(
    query: String, p: ChatPalette, focusNonce: Int, onQuery: (String) -> Unit, onPutAway: () -> Unit,
) {
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    LaunchedEffect(focusNonce) { if (focusNonce > 0) runCatching { focus.requestFocus() } }
    Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f).clip(RoundedCornerShape(10.dp)).background(p.field).padding(horizontal = 12.dp, vertical = 8.dp)) {
            // The placeholder is the field's own label, so TalkBack reads it once (from the field).
            if (query.isEmpty()) Text(ChatSearch.fieldLabel, color = p.secondary, fontSize = 16.sp, modifier = Modifier.clearAndSetSemantics {})
            // Whether the field had the cursor: only losing it puts an empty row away, not the first frame without it.
            val had = remember { booleanArrayOf(false) }
            BasicTextField(
                value = query, onValueChange = onQuery, singleLine = true,
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                // Search leaves the keyboard: the list is already filtered as the words are typed.
                keyboardActions = KeyboardActions(onSearch = { focusManager.clearFocus() }),
                textStyle = TextStyle(color = p.primary, fontSize = 16.sp),
                cursorBrush = SolidColor(p.link),
                modifier = Modifier.fillMaxWidth().heightIn(min = 21.dp).focusRequester(focus)
                    .onFocusChanged { f ->
                        if (had[0] && !f.isFocused && !ChatSearch.searching(query)) onPutAway()
                        had[0] = f.isFocused
                    }
                    .then(if (query.isEmpty()) Modifier.semantics { contentDescription = ChatSearch.fieldLabel } else Modifier),
            )
        }
        Box(
            Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = ChatSearch.closeAction, onClick = onPutAway)
                .semantics { contentDescription = ChatSearch.closeAction },
            contentAlignment = Alignment.Center,
        ) {
            // Drawn, as the magnifier is.
            Canvas(Modifier.size(12.dp)) {
                val stroke = 2.dp.toPx()
                drawLine(p.secondary, Offset(0f, 0f), Offset(size.width, size.height), strokeWidth = stroke, cap = StrokeCap.Round)
                drawLine(p.secondary, Offset(size.width, 0f), Offset(0f, size.height), strokeWidth = stroke, cap = StrokeCap.Round)
            }
        }
    }
}
