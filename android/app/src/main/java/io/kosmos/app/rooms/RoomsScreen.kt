package io.kosmos.app.rooms

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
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
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.agents.AgentsPalette
import io.kosmos.app.agents.agentsPalette
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Rooms
import io.kosmos.app.board.RoomsPoller
import io.kosmos.app.chat.LinkPreviewColors
import io.kosmos.app.chat.LinkPreviewPictures
import io.kosmos.app.chat.LinkPreviewUnder
import io.kosmos.app.chat.noEmptyScrolls
import io.kosmos.app.sweep.SweepDots
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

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
    /** The board's own Projects page (making a project, the archive and the rest are there). */
    onOpenBoard: () -> Unit,
    /** An archived project, on the board page. */
    onOpenArchived: (Rooms.Project) -> Unit,
    modifier: Modifier = Modifier,
    /** Held by the host, so Back from a room comes back to the same place in a long list. */
    listState: LazyListState = rememberLazyListState(),
    /** The Archived fold, held by the host for the same reason. */
    archivedOpen: MutableState<Boolean> = rememberSaveable { mutableStateOf(false) },
) {
    val p = agentsPalette()
    val shown = remember(list) { Rooms.shown(list) }   // not sorted again on every recomposition
    var showArchived by archivedOpen
    Column(modifier = modifier.fillMaxSize().background(p.ground)) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().background(p.card)) {
            Text("Projects", color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.weight(1f).padding(start = 16.dp).semantics { heading() })
            TextButton(onClick = onOpenBoard, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(BOARD_WORD, color = p.primary, modifier = Modifier.semantics { contentDescription = "Open Projects on the board page, to make a project" })
            }
        }
        HorizontalDivider(color = p.separator)
        if (shown.open.isEmpty() && shown.archived.isEmpty()) {
            if (behind) Box(Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp)) { Banner(p, Rooms.listUnreadable + " " + Rooms.listUnreadableWhy) }
            // Behind: the banner says the list could not be read, so "No projects yet" under it would contradict it.
            if (!behind) Message(p, "No projects yet.", "Point Kosmos at a folder you already have, and put an agent on it.")
            return@Column
        }
        LazyColumn(state = listState, modifier = Modifier.fillMaxSize(), contentPadding = PaddingValues(16.dp)) {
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
                // An archived project is not a live room (the iPhone's openRequested never opens one). Its row says so,
                // as the iPhone's ArchivedRow, and here also opens the project on the board page, which the iPhone's row
                // does not (it is not a button there): Android has no archive view, so the board's is the way in.
                if (showArchived) itemsIndexed(shown.archived, key = { _, pr -> "archived:" + pr.id }) { i, project ->
                    CardRow(p, first = i == 0, last = i == shown.archived.lastIndex) {
                        ArchivedRow(p, project) { onOpenArchived(project) }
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
    Rooms.Word.QUESTION, Rooms.Word.QUESTION_HELD -> p.pillWord(Agents.Pill.ASKS)
    Rooms.Word.ISSUE -> p.pillWord(Agents.Pill.PROBLEM)
    Rooms.Word.WORKING -> p.pillWord(Agents.Pill.WORKING)
    else -> p.secondary
}

@Composable
private fun ProjectRow(p: AgentsPalette, project: Rooms.Project, agentsUnreadable: Boolean, onOpen: () -> Unit) {
    val word = Rooms.word(project, agentsUnreadable)
    val bubble = Rooms.unreadBubble(project.unread)
    val spoken = listOfNotNull(project.name, word?.text, bubble?.let { if (project.quiet) "$it unread, muted" else "$it unread" },
        project.description.ifEmpty { null }).joinToString(", ")
    Column(
        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 64.dp)
            .clickable(role = Role.Button, onClickLabel = "Open the room", onClick = onOpen)
            .semantics(mergeDescendants = true) { contentDescription = spoken }
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(project.name, color = p.primary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            if (word != null) {
                if (word == Rooms.Word.WORKING) {
                    Text(word.text, color = wordColor(p, word), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.background(p.pillGround(Agents.Pill.WORKING), RoundedCornerShape(50))
                            .padding(horizontal = 8.dp, vertical = 2.dp))
                } else {
                    Text(word.text, color = wordColor(p, word), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
            if (bubble != null) {
                // The board's bubble (.pj-unread, the iPhone's UnreadBubble): red with white, grey when the project is quiet.
                Text(bubble, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold,
                    modifier = Modifier.padding(start = 6.dp)
                        .background(if (project.quiet) UNREAD_QUIET else UNREAD_RED, RoundedCornerShape(50))
                        .padding(horizontal = 7.dp, vertical = 1.dp))
            }
        }
        if (project.description.isNotEmpty()) {
            Text(project.description, color = p.secondary, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun ArchivedRow(p: AgentsPalette, project: Rooms.Project, onOpen: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxWidth().defaultMinSize(minHeight = 56.dp)
            .clickable(role = Role.Button, onClickLabel = "Open on the board page", onClick = onOpen)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Text(project.name, color = p.primary, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text("Archived", color = p.secondary, fontSize = 13.sp)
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
    /** The room's unsent words, kept by the poller so a tab switch never loses them. */
    draft: String,
    /** Words given back after a post that did not go, until taken ([onReturnedTaken]). */
    returned: String?,
    onReturnedTaken: () -> Unit,
    /** Words of a not-confirmed post the room now shows: a box holding exactly them is cleared (taken by [onKeptTaken]). */
    kept: String? = null,
    onKeptTaken: () -> Unit = {},
    onDraft: (String) -> Unit,
    /** A post on its way, and what the last one came to, for this room (the poller's Box). */
    box: RoomsPoller.Box,
    /** This room's posts on their way and the ones that did not go, oldest first (kosmos#10064). */
    pending: List<Rooms.Pending> = emptyList(),
    /** Delete on a bubble that did not go. */
    onDiscard: (String) -> Unit = {},
    /** Posts the words (run by the host, so the answer is kept if this screen goes). */
    onPost: (String) -> Unit,
    /** The board's own page for this room (Reopen, reactions and the rest are there). */
    onOpenBoard: () -> Unit,
    /** kosmos#10064: who needs the person on this project, from the projects list (null: nobody). */
    needs: Rooms.NeedsNotice? = null,
    /** A dismiss that did not go: the row's session and the sentence. */
    needsFailed: Rooms.NeedsFailed? = null,
    /** The sessions in this room whose dismiss is out (their Dismiss waits). */
    needsDismissing: Set<String> = emptySet(),
    /** kosmos#10064 piece 3b: the working line in pieces (each name marked bold), null for nobody or no current status. */
    working: List<Pair<String, Boolean>>? = null,
    /** Answer or Open on a row: that agent's chat; false when it cannot open now (the board page opens instead). */
    onOpenAgent: (String) -> Boolean = { false },
    /**
     * Dismiss on a row; the host runs it and calls back with the sentence to say, or null (nothing to say, or the room
     * was left or opened again meanwhile).
     */
    onDismissNeeds: (Rooms.NeedsRow, (String?) -> Unit) -> Unit = { _, done -> done(null) },
    onClearNeedsFailed: () -> Unit = {},
    /** kosmos#8046 (audit item 1): the pictures of the room's link preview cards; null draws cards without them. */
    previews: LinkPreviewPictures<ImageBitmap>? = null,
    /** kosmos#11478: this room's /giphy preview; null leaves /giphy to go as words (a preview without its host). */
    gif: io.kosmos.app.board.GifPreviewer<android.graphics.drawable.Drawable>? = null,
    /** The preview's Send, with the GIF's copy: posted as a post carrying it (run by the host, as [onPost]); null when
     *  the room took it, otherwise the line saying why not (Gifs.roomRefusal). */
    onSendGif: (attachment: String, text: String) -> String? = { _, _ -> io.kosmos.app.board.Gifs.sendFailed },
    /** Whether a post is on its way in this room now (read live, not as this composition saw it). */
    gifBlocked: () -> Boolean = { false },
    modifier: Modifier = Modifier,
) {
    val p = agentsPalette()
    val context = LocalContext.current
    // Numbered, so a second dismiss within the moment is said and timed again although its sentence is the same.
    var heard by remember(project.id) { mutableStateOf<Pair<Int, String>?>(null) }
    var heardCount by remember(project.id) { mutableIntStateOf(0) }
    // What the spoken line says now. The line stays in place and its words change, the change a live region is announced
    // on (a node that appears from nothing is not reliably said). The same sentence again goes blank for a frame first.
    var spoken by remember(project.id) { mutableStateOf("") }
    LaunchedEffect(heard?.first) {
        val said = heard?.second ?: return@LaunchedEffect
        if (spoken.isNotEmpty()) { spoken = ""; withFrameNanos { } }
        spoken = said
        delay(HEARD_FOR_MS)
        spoken = ""
        heard = null
    }
    val rows = remember(state.rows) { Rooms.drawn(state) }   // not folded again on every key press
    val sending = box.sending
    val line = box.line
    var tooLong by remember(project.id) { mutableStateOf(false) }
    // kosmos#11478: why a /giphy did not open (no words, too many), said above the box until the next key press.
    var gifLine by remember(project.id) { mutableStateOf<String?>(null) }
    // The field's own text, so typing never waits a frame for the poller (a field fed back through a flow drops keys
    // and breaks the keyboard's composing). The poller keeps a copy for a tab switch. Words it gives back after a post
    // that did not go arrive as [returned], and wait there until the field is empty (the iPhone's takeReturned): words
    // typed meanwhile are never overwritten, and the ones that did not go are never dropped.
    var text by remember(project.id) { mutableStateOf(draft) }
    val fieldEmpty = text.isBlank()
    LaunchedEffect(returned, fieldEmpty) {
        val into = returned?.let { Rooms.takeReturnedInto(it, text) } ?: return@LaunchedEffect
        if (into != text) { text = into; onDraft(into) }
        onReturnedTaken()
    }
    LaunchedEffect(kept) {
        if (kept != null) {
            if (Rooms.flat(text) == Rooms.flat(kept)) { text = ""; onDraft("") }   // it went: never posted twice
            onKeptTaken()
        }
    }
    val timeFormat = remember(context) { android.text.format.DateFormat.getTimeFormat(context) }
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    // A new post's bubble is shown at once: the list goes to its end (index 0, reversed) for a new one only, by id, so
    // one dropped and one added in the same frame still scrolls, and a Delete never does.
    val shownPending = remember(project.id) { pending.map { it.id }.toMutableSet() }
    val bubbleIds = pending.map { it.id }
    LaunchedEffect(bubbleIds) {
        val added = bubbleIds.any { it !in shownPending }
        shownPending += bubbleIds
        if (added) listState.animateScrollToItem(0)
    }

    // The list is reversed (newest at the bottom, index 0): reaching its far end reads the page before.
    // At the top once laid out with the oldest item in view (never before the first layout, which would read an
    // earlier page on opening).
    val atTop by remember { derivedStateOf {
        val info = listState.layoutInfo
        info.visibleItemsInfo.isNotEmpty() && info.visibleItemsInfo.last().index == info.totalItemsCount - 1
    } }
    // At the top, the earlier page reads by itself; so does a read room with nothing drawable but earlier pages (no item
    // to scroll to). After a failure only Try again reads it. loadingOlder is a key because a refresh can move the cursor
    // while a read is out: that read's answer is then dropped, and its end is the only thing left to start the next one.
    val nothingDrawn = state.rows != null && rows.isEmpty()
    LaunchedEffect(atTop, nothingDrawn, state.older?.cursor, state.loadingOlder) {
        if (!(atTop || nothingDrawn) || state.olderFailed || !Rooms.canLoadOlder(state)) return@LaunchedEffect
        // A page that just landed moved the cursor before the list laid it out, so atTop may still describe the list
        // without it: wait one frame and look again, so no page is read past what the screen needs.
        withFrameNanos { }
        val info = listState.layoutInfo
        val stillTop = nothingDrawn || (info.visibleItemsInfo.isNotEmpty() && info.visibleItemsInfo.last().index == info.totalItemsCount - 1)
        if (stillTop) onLoadOlder()
    }

    // A newer post arrived: a list keyed by id stays on the row it showed, so the new ones would land out of sight.
    // Brought into view when the person was at the newest post before (the list still anchored on that row, however
    // many arrived in one read), or when it is their own. Not when the newest one went (Rooms.followsNewest), so every
    // change of rows is looked at: the ids the list has shown must be current when that happens.
    val newest = rows.lastOrNull()
    var lastNewest by remember(project.id) { mutableStateOf<String?>(null) }
    var seenIds by remember(project.id) { mutableStateOf(emptySet<String>()) }
    LaunchedEffect(rows) {
        val before = lastNewest
        val had = seenIds
        lastNewest = newest?.id
        seenIds = had + rows.map { it.id }
        // With a bubble at the foot (index 0) this is false, and need not be true: the list stays on the bubble, and the
        // new rows land just above it, in view.
        val firstVisible = listState.layoutInfo.visibleItemsInfo.firstOrNull()?.key
        if (Rooms.followsNewest(before, had, newest, firstVisible)) listState.scrollToItem(0)
    }

    Column(modifier = modifier.fillMaxSize().background(p.ground).imePadding()) {
        Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.fillMaxWidth().background(p.card)) {
            TextButton(onClick = onBack, modifier = Modifier.heightIn(min = 48.dp)) {
                Text("‹ Projects", color = p.primary, modifier = Modifier.semantics { contentDescription = "Back to projects" })
            }
            Text(project.name, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f).semantics { heading() })
            TextButton(onClick = onOpenBoard, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(BOARD_WORD, color = p.primary, modifier = Modifier.semantics { contentDescription = "Open this room on the board page" })
            }
        }
        HorizontalDivider(color = p.separator)
        needs?.let { notice ->
            NeedsBand(p, project.id, notice, needsFailed, needsDismissing, onAct = { s -> if (!onOpenAgent(s)) onOpenBoard() },
                onDismiss = onDismissNeeds, onSaid = { heard = ++heardCount to it }, onClearFailed = onClearNeedsFailed)
        }
        // A dismiss that went, said (a polite live region, as the app's other spoken lines) and shown for a moment. Kept
        // here, not in the notice, so it is still said when its row was the last and the notice went with it.
        SpokenLine(spoken, p.secondary, Modifier.padding(horizontal = 16.dp, vertical = if (spoken.isEmpty()) 0.dp else 4.dp))

        Box(Modifier.weight(1f).fillMaxWidth()) {
            when {
                state.rows == null && !state.failed -> AndroidView(modifier = Modifier.align(Alignment.Center), factory = { SweepDots(it) })
                // Nothing read yet and the first read failed: said in the middle (nothing shown, so nothing "behind").
                state.rows == null -> Text(Rooms.roomFirstUnreadable, color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp))
                // A project with nobody on it says so, as the iPhone's: a post there would reach nobody.
                Rooms.roomEmpty(state, rows) && pending.isEmpty() -> Text(Rooms.emptyRoomLine(project.members), color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center,
                    modifier = Modifier.align(Alignment.Center).padding(24.dp))
                // Every post archived: not "Nothing here yet", the boundary alone.
                rows.isEmpty() && pending.isEmpty() && Rooms.archiveBoundaryShown(state) -> Box(Modifier.align(Alignment.Center).padding(24.dp)) {
                    ArchivedBoundary(p, onOpenBoard)
                }
                else -> LazyColumn(state = listState, reverseLayout = true, modifier = Modifier.fillMaxSize().noEmptyScrolls(listState),
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 8.dp)) {
                    // Reversed: item 0 is the newest, drawn at the bottom; the posts on their way are newer still.
                    items(pending.asReversed(), key = { "pending:" + it.id }) { PendingBubble(p, it) { onDiscard(it.id) } }
                    val n = rows.size
                    itemsIndexed(rows.asReversed(), key = { _, r -> r.id }) { ri, row ->
                        val i = n - 1 - ri
                        RoomRow(p, row, first = Rooms.startsRun(rows, i), last = i == n - 1 || Rooms.startsRun(rows, i + 1),
                            name = Rooms.senderName(row, project.members), time = row.at?.let { timeFormat.format(java.util.Date(it)) }, previews = previews,
                            // kosmos#11180: a corrected post's marks, and a jump to the other post (reversed list: the
                            // posts on their way come first, then the newest row).
                            corrected = Rooms.correctedTarget(row, rows), replacedLoaded = Rooms.replacedTarget(row, rows) != null,
                            nameOf = { Rooms.senderName(it, project.members) },
                            jump = { id -> Rooms.jumpIndex(rows, pending.size, id)?.let { scope.launch { listState.animateScrollToItem(it) } } })
                    }
                    // Reversed, so this last item is the top: the start of the live part with messages archived.
                    if (Rooms.archiveBoundaryShown(state)) item(key = "meta:archived") { ArchivedBoundary(p, onOpenBoard) }
                    if (state.loadingOlder || state.olderFailed) item(key = "meta:older") {
                        Box(Modifier.fillMaxWidth().padding(8.dp), contentAlignment = Alignment.Center) {
                            if (state.olderFailed) TextButton(onClick = onLoadOlder) { Text(Rooms.olderFailed, color = p.primary) }
                            else AndroidView(factory = { SweepDots(it) })
                        }
                    }
                }
            }
        }

        // kosmos#10064 piece 3b: the grouped working line (the board's paintRoomBusy), above the held notice as the
        // board's #pj-busy sits above it. Dots then words; TalkBack hears the words only, as one line.
        working?.let { parts ->
            // The dots by the first line, as the board's .act, when a long list of names wraps.
            Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 4.dp).semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.Top) {
                AndroidView(factory = { SweepDots(it).apply { sizeDp = 12f; framesPerSecond = 15.0; stillWhenReduced = true } }, modifier = Modifier.padding(top = 3.dp))
                Spacer(Modifier.width(6.dp))
                Text(buildAnnotatedString {
                    parts.forEach { (text, name) -> if (name) withStyle(SpanStyle(fontWeight = FontWeight.Bold)) { append(text) } else append(text) }
                }, color = p.secondary, fontSize = 13.sp)
            }
        }
        if (state.held) Box(Modifier.padding(horizontal = 12.dp)) { Banner(p, Rooms.heldNotice(state.heldUntil) { timeFormat.format(java.util.Date(it)) }) }
        if (state.failed && state.rows != null) Text(Rooms.roomUnreadable, color = p.secondary, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        if (gif != null) io.kosmos.app.chat.GifPreviewCard(
            gif, io.kosmos.app.chat.GifColors(card = p.card, edge = p.separator, primary = p.primary, secondary = p.secondary,
                accent = p.primary, onAccent = p.card),
            onSend = { gif.send(blocked = gifBlocked) { id, said -> onSendGif(id, said) } },
            onCancelled = {},
        )
        (if (tooLong) Rooms.postLine(Rooms.PostResult.Refused(Rooms.tooLong)) else gifLine ?: line)?.let { Text(it, color = p.secondary, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }

        Row(verticalAlignment = Alignment.Bottom, modifier = Modifier.fillMaxWidth().background(p.card).padding(8.dp)) {
            OutlinedTextField(
                value = text,
                onValueChange = { text = it; onDraft(it); tooLong = false; gifLine = null },
                placeholder = { Text(Rooms.placeholder(project.name), color = p.secondary) },
                maxLines = 6,
                colors = OutlinedTextFieldDefaults.colors(focusedTextColor = p.primary, unfocusedTextColor = p.primary,
                    focusedBorderColor = p.secondary, unfocusedBorderColor = p.separator, cursorColor = p.primary),
                modifier = Modifier.weight(1f),
            )
            val canPost = Rooms.canPost(sending, text, read = state.rows != null)
            TextButton(
                onClick = {
                    if (!Rooms.canPost(sending, text, read = state.rows != null)) return@TextButton   // a tap before the frame redraws
                    // kosmos#11478: "/giphy <words>" opens the private preview instead of posting (Gifs.typed, tested).
                    if (gif != null) when (val typed = io.kosmos.app.board.Gifs.typed(text)) {
                        io.kosmos.app.board.Gifs.Typed.Words -> {}
                        is io.kosmos.app.board.Gifs.Typed.Line -> { gifLine = typed.text; return@TextButton }
                        is io.kosmos.app.board.Gifs.Typed.Open -> { gifLine = null; if (gif.open(typed.words)) { text = ""; onDraft("") }; return@TextButton }
                    }
                    gifLine = null
                    if (text.trim().length > Rooms.postMax) { tooLong = true; return@TextButton }
                    val words = text
                    text = ""
                    onDraft("")   // at once: back in this room before the post starts, the box is not refilled with it
                    onPost(words)
                },
                enabled = canPost,
                modifier = Modifier.heightIn(min = 48.dp),
            ) { Text(if (sending) SENDING_WORD else "Post", fontWeight = FontWeight.SemiBold, color = if (canPost) p.primary else p.secondary) }
        }
    }
}

@Composable
private fun RoomRow(p: AgentsPalette, row: Rooms.Row, first: Boolean, last: Boolean, name: String, time: String?,
                    previews: LinkPreviewPictures<ImageBitmap>? = null,
                    corrected: Rooms.Row? = null, replacedLoaded: Boolean = false,
                    nameOf: (Rooms.Row) -> String = { "" }, jump: (String) -> Unit = {}) {
    if (row.kind == Rooms.Kind.KOSMOS) {
        // Kosmos's own lines (notes, valve bands, refusals): centred, quiet, no bubble.
        Text(row.text, color = p.secondary, fontSize = 13.sp, textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 8.dp))
        return
    }
    val mine = row.byPerson
    val align = if (mine) Alignment.End else Alignment.Start
    // kosmos#8046 (audit item 1): the post is one TalkBack stop (Rooms.spoken); a link preview under it is its own stop,
    // in the iPhone's spoken words, so it sits outside the post's cleared part, and the lines after it stay unread as before.
    Column(horizontalAlignment = align, modifier = Modifier.fillMaxWidth().padding(top = if (first) 10.dp else 2.dp)) {
        // kosmos#11180: the name is said in the post's own stop (Rooms.spoken), so its line above the marks is silent.
        Column(horizontalAlignment = align, modifier = Modifier.fillMaxWidth().clearAndSetSemantics { }) {
            if (first && !mine) {
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp)) {
                    Text(name, color = p.secondary, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    // The iPhone's tag on a message from outside this Kosmos (RoomBubble).
                    if (row.kind == Rooms.Kind.EXTERNAL) Text(if (row.externalAgent) "  External agent" else "  External", color = p.secondary, fontSize = 11.sp)
                }
            }
        }
        CorrectionMarks(p, row, corrected, replacedLoaded, nameOf, jump)
        Column(
            horizontalAlignment = align,
            modifier = Modifier.fillMaxWidth().clearAndSetSemantics { contentDescription = Rooms.spoken(row, name, time) },
        ) {
            // The bubble takes the width its words need, up to its share of the row, on the sender's side.
            Box(Modifier.fillMaxWidth(BUBBLE_SHARE), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                Text(
                    Rooms.shownText(row), color = if (mine) p.card else p.primary, fontSize = 15.sp,
                    fontStyle = if (row.text.isBlank()) FontStyle.Italic else FontStyle.Normal,
                    modifier = Modifier.background(if (mine) p.primary else p.card, RoundedCornerShape(16.dp))
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                )
            }
        }
        row.preview?.let { pv ->
            BoxWithConstraints(Modifier.fillMaxWidth(BUBBLE_SHARE), contentAlignment = if (mine) Alignment.CenterEnd else Alignment.CenterStart) {
                LinkPreviewUnder(pv, previews, maxWidth, LinkPreviewColors(p.card, p.separator, p.primary, p.secondary),
                    modifier = Modifier.padding(top = 2.dp))
            }
        }
        Column(horizontalAlignment = align, modifier = Modifier.fillMaxWidth().clearAndSetSemantics { }) {
            if (row.unverified) Text(Rooms.unverifiedLine, color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp))
            Rooms.silenceLine(row)?.let { Text(it, color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp)) }
            Rooms.missedLine(row)?.let { Text(it, color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp)) }
            if (last && time != null) Text(time, color = p.secondary, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
        }
    }
}

/**
 * kosmos#11180: the page's two marks for a corrected post (kosmos#11171), above the post's own words, which stay, in the
 * page's order (Corrects, then Replaced, for a post in a chain with both). On a
 * replaced post "Replaced by a later message", a jump when the later post is loaded here and words alone when not; on
 * the later post "Corrects:" with the earlier post's gist as a jump, or "Corrects an earlier message" alone. Each jump
 * is its own TalkBack stop, read in the page's aria-label words, 48 dp tall; the post's spoken words are its own only.
 */
@Composable
private fun CorrectionMarks(p: AgentsPalette, row: Rooms.Row, corrected: Rooms.Row?, replacedLoaded: Boolean,
                            nameOf: (Rooms.Row) -> String, jump: (String) -> Unit) {
    val mine = row.byPerson
    val align = if (mine) Alignment.End else Alignment.Start
    @Composable
    fun quote(text: String, bold: Boolean, said: String, to: String) {
        Text(text, color = p.secondary, fontSize = 13.sp, fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal, maxLines = 2, overflow = TextOverflow.Ellipsis,
            modifier = Modifier.fillMaxWidth(BUBBLE_SHARE).heightIn(min = 48.dp)
                .clickable(role = Role.Button) { jump(to) }
                .clearAndSetSemantics { contentDescription = said }
                .drawBehind { drawLine(p.separator, Offset(0f, 6.dp.toPx()), Offset(0f, size.height - 6.dp.toPx()), 2.dp.toPx()) }
                .padding(start = 10.dp, end = 6.dp, top = 12.dp, bottom = 12.dp))
    }
    Column(horizontalAlignment = align, modifier = Modifier.fillMaxWidth()) {
        if (row.corrects != null) {
            Text(Rooms.correctsWords(corrected != null), color = p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
            if (corrected != null) {
                val gist = Rooms.gist(corrected, nameOf(corrected))
                quote(gist, false, Rooms.correctsJumpLabel(gist), corrected.id)
            }
        }
        val later = row.replacedBy
        if (later != null) {
            if (replacedLoaded) quote(Rooms.replacedWords, true, Rooms.replacedJumpLabel, later)
            else Text(Rooms.replacedWords, color = p.secondary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
        }
    }
}

/**
 * A post on its way or one that did not go (the iPhone's pendingView): the person's own bubble, faded, with "Sending…"
 * or what it came to under it, and Delete once it has a line.
 */
@Composable
private fun PendingBubble(p: AgentsPalette, item: Rooms.Pending, onDiscard: () -> Unit) {
    Column(horizontalAlignment = Alignment.End, modifier = Modifier.fillMaxWidth().padding(top = 10.dp)) {
        Box(Modifier.fillMaxWidth(BUBBLE_SHARE), contentAlignment = Alignment.CenterEnd) {
            Text(item.words, color = p.card, fontSize = 15.sp,
                modifier = Modifier.alpha(0.55f).background(p.primary, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 8.dp))
        }
        // A post that did not go, or cannot be told, is marked apart from one on its way (the iPhone's dangerWord).
        Text(item.line ?: SENDING_WORD, color = if (item.line != null) p.pillWord(Agents.Pill.PROBLEM) else p.secondary, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 6.dp, vertical = 2.dp))
        if (item.line != null) TextButton(onClick = onDiscard, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(DELETE_WORD, color = p.primary, fontSize = 13.sp, modifier = Modifier.semantics { contentDescription = "Delete this post: " + item.words.take(DELETE_NAMES_UP_TO) })
        }
    }
}

/**
 * A polite live region that stays composed: empty, it takes no room; its words changing is what is announced
 * (a node that appears from nothing is not reliably said).
 */
@Composable
private fun SpokenLine(text: String, color: Color, modifier: Modifier = Modifier) {
    Text(text, color = color, fontSize = 13.sp,
        modifier = modifier.then(if (text.isEmpty()) Modifier.height(0.dp) else Modifier)
            .semantics { liveRegion = LiveRegionMode.Polite })
}

/**
 * "Cleo needs you on this project." under the room's header (the iPhone's needsLine, the board's pjNeedsNotice): one
 * member's row under its head, which already names it; several behind Show / Hide, so the band never takes the room
 * over. Each row has its reason, its action (Answer or Open: that agent's chat) and Dismiss, which waits while its
 * dismiss is on its way. A dismiss that went is said aloud while the room is still open; one that did not stays
 * under the notice, its button reading Try again, until the rows change or the room opens again.
 */
@Composable
private fun NeedsBand(
    p: AgentsPalette,
    projectId: String,
    notice: Rooms.NeedsNotice,
    failed: Rooms.NeedsFailed?,
    dismissing: Set<String>,
    onAct: (String) -> Unit,
    onDismiss: (Rooms.NeedsRow, (String?) -> Unit) -> Unit,
    onSaid: (String) -> Unit,
    onClearFailed: () -> Unit,
) {
    var open by remember(projectId) { mutableStateOf(false) }
    // The failure line's words. Another row failing says the same sentence, so the line goes blank for a frame first:
    // its words changing is what is announced.
    var failText by remember(projectId) { mutableStateOf("") }
    LaunchedEffect(failed) {
        val said = failed?.said
        if (said == null) { failText = ""; return@LaunchedEffect }
        if (failText.isNotEmpty()) { failText = ""; withFrameNanos { } }
        failText = said
    }
    // The rows changed: an old failure line no longer says anything about them.
    val keys = notice.rows.map { it.session to it.key }
    var lastKeys by remember(projectId) { mutableStateOf(keys) }
    // Only when the failed row itself changed or went: another row's change (a list read moving its key) leaves the
    // line, so a failure is not wiped by an unrelated read before it is heard. Another row's dismiss that went still
    // clears it in the poller, as the iPhone's does.
    LaunchedEffect(keys) {
        if (keys == lastKeys) return@LaunchedEffect
        val was = failed?.let { f -> lastKeys.firstOrNull { it.first == f.session } }
        lastKeys = keys
        if (failed != null && was !in keys) onClearFailed()
    }
    val folded = notice.rows.size > 1
    Column(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 8.dp).background(p.banner, RoundedCornerShape(10.dp))
        .padding(horizontal = 12.dp, vertical = 6.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(notice.head, color = p.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            if (folded) TextButton(onClick = { open = !open }, modifier = Modifier.heightIn(min = 48.dp)) {
                Text(if (open) "Hide" else "Show", color = p.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.semantics { contentDescription = if (open) "Hide who needs you" else "Show who needs you" })
            }
        }
        if (!folded || open) for (row in notice.rows) {
            val named = notice.namedInHead == row.session
            Text(if (named) row.why else "${row.name}: ${row.why}", color = p.secondary, fontSize = 13.sp)
            Row {
                TextButton(onClick = { onAct(row.session) }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text(row.act, color = p.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.semantics { contentDescription = "${row.act} ${row.name}" })
                }
                TextButton(
                    onClick = {
                        if (row.session in dismissing) return@TextButton
                        onDismiss(row) { said ->
                            // A dismiss that did not go is drawn and said once, by the failure line below.
                            if (said == Rooms.needsDismissed) onSaid(said)
                        }
                    },
                    enabled = row.session !in dismissing,
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    val label = if (failed?.session == row.session) "Try again" else "Dismiss"
                    // Dimmed while its dismiss is out, as Post is while it cannot send.
                    Text(label, color = if (row.session in dismissing) p.secondary else p.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.semantics { contentDescription = if (label == "Dismiss") "Dismiss ${row.name}" else "Try again, dismiss ${row.name}" })
                }
            }
        }
        SpokenLine(failText, p.secondary, Modifier.padding(top = if (failText.isEmpty()) 0.dp else 4.dp))
    }
}

/**
 * The start of the live part with messages archived (the iPhone's archiveBoundary). The archive view is the board
 * page's, not built here, so its button opens this room there.
 */
@Composable
private fun ArchivedBoundary(p: AgentsPalette, onOpenBoard: () -> Unit) {
    Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        Text(Rooms.archivedBoundary, color = p.secondary, fontSize = 13.sp, textAlign = TextAlign.Center)
        TextButton(onClick = onOpenBoard, modifier = Modifier.heightIn(min = 48.dp)) { Text(Rooms.archivedOnBoard, color = p.primary) }
    }
}

/** The button for the board's own page, on the list and in a room. */
private const val BOARD_WORD = "Board"
/** Under a post on its way (the iPhone's pendingView), and the button on one that did not go. */
private const val SENDING_WORD = "Sending…"
private const val DELETE_WORD = "Delete"
/** How much of a post Delete's spoken name reads out (a post can run to Rooms.postMax). */
private const val DELETE_NAMES_UP_TO = 80
/** How long a dismiss's sentence stays under the header once said. */
private const val HEARD_FOR_MS = 4_000L

/** The board's unread bubble (.pj-unread), and its grey for a quiet project (iOS systemGray, as the iPhone's). */
private val UNREAD_RED = Color(0xFFD93A2F)
private val UNREAD_QUIET = Color(0xFF8E8E93)

/** A bubble's widest share of the room's width. */
private const val BUBBLE_SHARE = 0.82f
