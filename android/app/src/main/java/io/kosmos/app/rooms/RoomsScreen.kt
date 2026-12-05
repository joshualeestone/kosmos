package io.kosmos.app.rooms

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.agents.AgentsPalette
import io.kosmos.app.agents.agentsPalette
import io.kosmos.app.board.Rooms
import io.kosmos.app.sweep.SweepDots

/**
 * kosmos#8046 rooms: the native Projects list (ios/Kosmos/ProjectsView.swift's list) and one project's room
 * (RoomView.swift), in the board's light and dark tokens (the Agents palette). Every decision is a Rooms step
 * (RoomsLogic.kt, unit-tested); this file only draws. Compile-verified; what still needs a device is listed in the plan.
 *
 * Not drawn here (named in .claude/plans/rooms-8046.md): the parent/child tree and its lines (the list is flat, newest
 * first), faces, the sort menu, search, reactions, replies, mentions, delete, attach, the archive, Reopen, project info.
 */

// MARK: the list

@Composable
fun ProjectsScreen(
    list: Rooms.ProjectList,
    behind: Boolean,
    onOpen: (Rooms.Project) -> Unit,
    modifier: Modifier = Modifier,
) {
    val p = agentsPalette()
    val shown = Rooms.shown(list)
    var showArchived by rememberSaveable { mutableStateOf(false) }
    Box(modifier = modifier.fillMaxSize().background(p.ground)) {
        if (shown.open.isEmpty() && shown.archived.isEmpty()) {
            Message(p, "No projects yet.", "Point Kosmos at a folder you already have, and put an agent on it.")
            return@Box
        }
        LazyColumn(modifier = Modifier.fillMaxSize(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
            if (behind) item(key = "banner") { Banner(p, Rooms.listUnreadable + " " + Rooms.listUnreadableWhy) }
            if (shown.open.isEmpty()) {
                item(key = "all-archived") {
                    Column(Modifier.fillMaxWidth().padding(vertical = 12.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("Nothing here right now.", color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.semantics { heading() })
                        Text("Everything you have is archived.", color = p.secondary, fontSize = 15.sp)
                    }
                }
            }
            itemsIndexed(shown.open, key = { _, pr -> "project:" + pr.id }) { i, project ->
                CardRow(p, first = i == 0, last = i == shown.open.lastIndex) {
                    ProjectRow(p, project, list.agentsUnreadable) { onOpen(project) }
                }
            }
            if (shown.archived.isNotEmpty()) {
                item(key = "archived-head") {
                    Text(
                        "Archived (${shown.archived.size})" + if (showArchived) "  ▾" else "  ▸",
                        color = p.primary, fontSize = 16.sp,
                        modifier = Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 8.dp).heightIn(min = 48.dp)
                            .clickable(role = Role.Button, onClickLabel = if (showArchived) "Hide archived projects" else "Show archived projects") {
                                showArchived = !showArchived
                            }
                            .padding(vertical = 12.dp),
                    )
                }
                if (showArchived) itemsIndexed(shown.archived, key = { _, pr -> "archived:" + pr.id }) { i, project ->
                    CardRow(p, first = i == 0, last = i == shown.archived.lastIndex) {
                        ProjectRow(p, project, list.agentsUnreadable) { onOpen(project) }
                    }
                }
            }
        }
    }
}

@Composable
private fun CardRow(p: AgentsPalette, first: Boolean, last: Boolean, content: @Composable () -> Unit) {
    val shape = RoundedCornerShape(
        topStart = if (first) 10.dp else 0.dp, topEnd = if (first) 10.dp else 0.dp,
        bottomStart = if (last) 10.dp else 0.dp, bottomEnd = if (last) 10.dp else 0.dp,
    )
    Column(Modifier.fillMaxWidth().background(p.card, shape)) {
        content()
        if (!last) HorizontalDivider(color = p.separator, modifier = Modifier.padding(start = 16.dp))
    }
}

/** The board's word colours (ProjectsView.wordColor): questions calm blue, an issue red, working green, the rest grey. */
private fun wordColor(p: AgentsPalette, w: Rooms.Word): Color = when (w) {
    Rooms.Word.QUESTION, Rooms.Word.QUESTION_HELD -> p.pillWord(io.kosmos.app.board.Agents.Pill.ASKS)
    Rooms.Word.ISSUE -> p.pillWord(io.kosmos.app.board.Agents.Pill.PROBLEM)
    Rooms.Word.WORKING -> p.pillWord(io.kosmos.app.board.Agents.Pill.WORKING)
    else -> p.secondary
}

@Composable
private fun ProjectRow(p: AgentsPalette, project: Rooms.Project, agentsUnreadable: Boolean, onOpen: () -> Unit) {
    val word = Rooms.word(project, agentsUnreadable)
    val bubble = Rooms.unreadBubble(project.unread)
    val spoken = listOfNotNull(project.name, word?.text, bubble?.let { "$it unread" }, project.description.ifEmpty { null }).joinToString(", ")
    Column(
        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 64.dp)
            .clickable(role = Role.Button, onClickLabel = "Open the room", onClick = onOpen)
            .semantics(mergeDescendants = true) { contentDescription = spoken }
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(project.name, color = p.primary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
            Spacer(Modifier.weight(1f).width(8.dp))
            if (word != null) {
                if (word == Rooms.Word.WORKING) {
                    Text(word.text, color = wordColor(p, word), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.background(p.pillGround(io.kosmos.app.board.Agents.Pill.WORKING), RoundedCornerShape(50))
                            .padding(horizontal = 8.dp, vertical = 2.dp))
                } else {
                    Text(word.text, color = wordColor(p, word), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
            if (bubble != null) {
                Text(bubble, color = if (project.quiet) p.secondary else p.card, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 6.dp)
                        .background(if (project.quiet) p.separator else p.primary, RoundedCornerShape(50))
                        .padding(horizontal = 7.dp, vertical = 1.dp))
            }
        }
        if (project.description.isNotEmpty()) {
            Text(project.description, color = p.secondary, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun Message(p: AgentsPalette, title: String, line: String) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
        Text(title, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        Text(line, color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center)
    }
}

@Composable
private fun Banner(p: AgentsPalette, words: String) {
    Text(
        words, color = p.secondary, fontSize = 13.sp,
        modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
            .background(p.banner, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
    )
}

// MARK: one room

@Composable
fun RoomScreen(
    project: Rooms.Project,
    state: Rooms.RoomState,
    onBack: () -> Unit,
    onLoadOlder: () -> Unit,
    /** Posts the words; the answer comes back so the box can say what happened. */
    onPost: suspend (String) -> Rooms.PostResult,
    modifier: Modifier = Modifier,
) {
    val p = agentsPalette()
    val context = LocalContext.current
    val rows = Rooms.drawn(state)
    var draft by rememberSaveable(project.id) { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var line by remember(project.id) { mutableStateOf<String?>(null) }
    var postNow by remember { mutableStateOf<String?>(null) }
    val listState = rememberLazyListState()

    // The list is reversed (newest at the bottom, index 0): reaching its far end reads the page before.
    val atTop by remember { derivedStateOf { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index == listState.layoutInfo.totalItemsCount - 1 } }
    LaunchedEffect(atTop, state.older?.cursor) { if (atTop && Rooms.canLoadOlder(state)) onLoadOlder() }

    LaunchedEffect(postNow) {
        val words = postNow ?: return@LaunchedEffect
        val result = onPost(words)
        sending = false
        postNow = null
        when (result) {
            is Rooms.PostResult.Posted -> { line = result.note; listState.scrollToItem(0) }
            is Rooms.PostResult.Refused -> { line = Rooms.postLine(result); if (draft.isEmpty()) draft = words }
            Rooms.PostResult.Unsure -> line = Rooms.unsureLine
        }
    }

    Column(modifier = modifier.fillMaxSize().background(p.ground).imePadding()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().background(p.card)) {
            TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("‹ Projects", color = p.primary, modifier = Modifier.semantics { contentDescription = "Back to projects" })
            }
            Text(project.name, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).padding(end = 16.dp).semantics { heading() })
        }
        HorizontalDivider(color = p.separator)

        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.rows == null && !state.failed -> AndroidView(modifier = Modifier.align(Alignment.Center), factory = { SweepDots(it) })
                rows.isEmpty() && state.rows != null -> Text(Rooms.emptyRoom, color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp))
                else -> LazyColumn(state = listState, reverseLayout = true, modifier = Modifier.fillMaxSize(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
                    // Reversed: item 0 is the newest, drawn at the bottom.
                    val n = rows.size
                    itemsIndexed(rows.asReversed(), key = { _, r -> r.id }) { ri, row ->
                        val i = n - 1 - ri
                        RoomRow(p, row, first = Rooms.startsRun(rows, i), last = i == n - 1 || Rooms.startsRun(rows, i + 1),
                            name = Rooms.senderName(row, project.members), time = row.at?.let { android.text.format.DateFormat.getTimeFormat(context).format(java.util.Date(it)) })
                    }
                    if (state.older?.cursor != null || state.olderFailed) item(key = "older") {
                        Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                            if (state.olderFailed) TextButton(onClick = onLoadOlder) { Text(Rooms.olderFailed, color = p.primary) }
                            else AndroidView(factory = { SweepDots(it) })
                        }
                    }
                }
            }
        }

        if (state.held) Banner(p, Rooms.heldNotice(state.heldUntil) { android.text.format.DateFormat.getTimeFormat(context).format(java.util.Date(it)) })
        if (state.failed) Text(Rooms.roomUnreadable, color = p.secondary, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        line?.let { Text(it, color = p.secondary, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }

        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.fillMaxWidth().background(p.card).padding(8.dp)) {
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it; line = null },
                placeholder = { Text(Rooms.placeholder(project.name), color = p.secondary) },
                maxLines = 6,
                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = p.primary, unfocusedTextColor = p.primary,
                    focusedBorderColor = p.secondary, unfocusedBorderColor = p.separator, cursorColor = p.primary),
                modifier = Modifier.weight(1f),
            )
            val canPost = !sending && draft.isNotBlank()
            TextButton(
                onClick = {
                    if (draft.trim().length > Rooms.postMax) { line = Rooms.postLine(Rooms.PostResult.Refused(Rooms.tooLong)); return@TextButton }
                    sending = true; line = null
                    postNow = draft; draft = ""
                },
                enabled = canPost,
                modifier = Modifier.heightIn(min = 48.dp),
            ) { Text(if (sending) "Sending…" else "Post", fontWeight = FontWeight.SemiBold, color = if (canPost) p.primary else p.secondary) }
        }
    }
}

@Composable
private fun RoomRow(p: AgentsPalette, row: Rooms.Row, first: Boolean, last: Boolean, name: String, time: String?) {
    if (row.kind == Rooms.Kind.KOSMOS) {
        // Kosmos's own lines (notes, valve bands, refusals): centred, quiet, no bubble.
        Text(row.text, color = p.secondary, fontSize = 13.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp))
        return
    }
    val mine = row.byPerson
    Column(
        horizontalAlignment = if (mine) Alignment.End else Alignment.Start,
        modifier = Modifier.fillMaxWidth().padding(top = if (first) 10.dp else 2.dp)
            .semantics(mergeDescendants = true) { },
    ) {
        if (first && !mine) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)) {
                Text(name, color = p.secondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                // The iPhone's tag on a message from outside this Kosmos (RoomBubble).
                if (row.kind == Rooms.Kind.EXTERNAL) Text(if (row.externalAgent) "  External agent" else "  External", color = p.secondary, fontSize = 11.sp)
            }
        }
        // The bubble takes the width its words need, up to its share of the row, on the sender's side.
        Box(Modifier.fillMaxWidth(BUBBLE_SHARE), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
            Text(
                row.text, color = if (mine) p.card else p.primary, fontSize = 15.sp,
                modifier = Modifier.background(if (mine) p.primary else p.card, RoundedCornerShape(16.dp))
                    .padding(horizontal = 12.dp, vertical = 8.dp),
            )
        }
        if (row.unverified) Text(Rooms.unverifiedLine, color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp))
        Rooms.silenceLine(row)?.let { Text(it, color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp)) }
        if (last && time != null) Text(time, color = p.secondary, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
    }
}

/** A bubble's widest share of the room's width. */
private const val BUBBLE_SHARE = 0.82f
