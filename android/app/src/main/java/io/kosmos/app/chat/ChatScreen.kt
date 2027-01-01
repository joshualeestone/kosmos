package io.kosmos.app.chat

import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.absoluteOffset
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.key
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.AbsoluteAlignment
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.foundation.layout.sizeIn
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.semantics.isTraversalGroup
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.scrollBy
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatDictation
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.board.ChatPoller
import io.kosmos.app.board.ChatSearch
import io.kosmos.app.board.LinkPreview
import io.kosmos.app.shell.AppTextSizeScope
import io.kosmos.app.sweep.SweepDots
import io.kosmos.app.sweep.SweepRing
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import kotlin.math.roundToInt
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import io.kosmos.app.board.ChatEmoji
import io.kosmos.app.board.ChatMarkdown
import androidx.compose.ui.input.nestedscroll.NestedScrollSource
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.unit.Velocity
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.animation.core.animate
import androidx.compose.runtime.mutableFloatStateOf
import io.kosmos.app.board.ChatPull
import kotlinx.coroutines.delay

/** The chat's colours: the board's tokens, as ChatView.swift and AgentsView.swift's Palette list them. */
class ChatPalette(val dark: Boolean) {
    private fun pair(light: Long, darkHex: Long) = Color((if (dark) darkHex else light) or 0xFF000000)
    val ground = pair(0xffffff, 0x000000)
    val primary = pair(0x1d1d1f, 0xf5f5f7)
    val secondary = pair(0x6e6e73, 0x98989d)
    val separator = pair(0xd2d2d7, 0x38383a)
    val personBubble = pair(0xe8ebf5, 0x1b1f65)
    val agentBubble = pair(0xfbf4e4, 0x252529)
    val link = pair(0x2457c5, 0x9db8ff)
    val banner = pair(0xf3efe6, 0x1c1f23)
    val danger = pair(0xc62828, 0xff6961)
    /** The chat header's word for an agent that asks (amber) or needs the person (red): AgentsView.swift's Palette
     *  askedWord and dangerWord, which Palette.word(tone) draws the DM header's status in. */
    val askedWord = pair(0x7a5200, 0xffca55)
    val dangerWord = pair(0xb3261e, 0xff6b5e)
    fun word(tone: Agents.Tone): Color = when (tone) {
        Agents.Tone.ASKED -> askedWord
        Agents.Tone.NEEDS_YOU -> dangerWord
        Agents.Tone.WORKING, Agents.Tone.QUIET -> secondary
    }
    val field = pair(0xf2f2f7, 0x1c1c1e)
    val send = pair(0x2457c5, 0x9db8ff)
    /** A choice button's fill (AgentsView.swift's Palette.card) and edge (ChatChoices.swift's optionStroke, 3:1). */
    val card = pair(0xffffff, 0x17191c)
    val optionStroke = pair(0x82878f, 0x6e7278)
    /** kosmos#8046: a way-through pill's hairline edge, as ChatView.swift's Palette.pillStroke: light mode only (white on
     *  the white ground barely shows without it), none in dark, where the card already stands off the black ground. */
    val pillStroke: Color? = if (dark) null else Color(0xFFE3E1DC)
    /** A permission's detail box (ChatChoices.swift's Palette.sunk): the ink at 5% (light) or the paper at 6% (dark). */
    val sunk = if (dark) Color(0xf5f5f4 or 0x0F000000) else Color(0x14161a or 0x0D000000)
}

@Composable
fun chatPalette(): ChatPalette { val dark = isSystemInDarkTheme(); return remember(dark) { ChatPalette(dark) } }

/**
 * kosmos#8046 slice 3: one agent's conversation, ported from ios/Kosmos/ChatView.swift (origin/main): bubbles (the
 * person's on the right, the agent's on the left), Kosmos's lines centred, a day line on each new day, the time under the
 * last bubble of a run, a phone-sent bubble faded until it is shown as sent, the failed lines and their Try again, the
 * dots loader only, and a composer of one to six lines where Return is a new line and only the arrow sends.
 * Every decision is in Chat (ChatLogic.kt, unit-tested); this file only draws.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun ChatScreen(
    name: String,
    state: ChatPoller.State,
    draft: String,
    onDraft: (String) -> Unit,
    /** The words, and the `at` of the agent's message they answer (kosmos#8046 slice C2), or null. Called on the main
     *  thread, as every callback here: the poller and ChatPollers are single-threaded by design. */
    onSend: suspend (String, String?) -> Boolean,
    onRetryPending: suspend (String) -> Unit,
    onRetryRow: suspend (Chat.Row) -> Unit,
    onDelete: (String) -> Unit,
    onOpenBoard: () -> Unit,
    onBack: () -> Unit,
    /** A press on a question's button (kosmos#7016). */
    onPress: (Chat.ChoiceOption, Chat.Choices) -> Unit = { _, _ -> },
    /** kosmos#10699: a press on an answer the agent offered on its reply: the row's id and the answer's words. */
    onAnswer: (String, String) -> Unit = { _, _ -> },
    /** true when a press is in the air, having said so above the box ("Still sending your choice"): a send then waits
     *  with its words left in the box (ChatView.send's dmChoiceBlocksSend). */
    onHoldForPress: () -> Boolean = { false },
    /** The poller's clock, which stamps an armed choice and the answered lock, so the buttons read them against it. */
    clock: () -> Long = { System.currentTimeMillis() },
    /** The box's words now (not as they were when Send was pressed). */
    currentDraft: () -> String,
    /** The clock the day lines are read against; the host ticks it each minute so "Today" rolls over at midnight. */
    now: Long,
    macName: String? = null,
    agentRunning: Boolean = true,
    /** kosmos#8046 slice D: the agent's row in the Agents list, kept current by its reads, for the header's status line
     *  and the working line (Agents.chatHeader); null (a session gone from the list) shows the name only. */
    agent: Agents.Agent? = null,
    /** kosmos#8046 slice C2: the chat's session, for a reply line's gist (an agent signing as its session name). */
    session: String = agent?.session.orEmpty(),
    /** kosmos#8046 item 8: what identifies this chat (the Mac and the session), so dictation never outlives it. */
    chatKey: Any? = session,
    /** The agent waits on an answer from the person (Chat.waitsOnAnswer), and waits on a permission prompt
     *  (awaitingApproval): a question or permission row with no buttons then says where to answer (Chat.askingNow). */
    waiting: Boolean = false,
    approval: Boolean = false,
    /** kosmos#11485: the bell in the top bar and its note; null draws no bell (no list to save against). */
    mute: ChatMute? = null,
    /** kosmos#8046 slice B: the top of the chat is on screen once the open has settled at the newest message: load the
     *  page before what is shown, if one is owed (ChatPoller.loadEarlier decides). */
    onEarlier: () -> Unit = {},
    /** Try again under an earlier page that failed. */
    onRetryEarlier: () -> Unit = {},
    /** kosmos#8046 slice E1: opens a row's files on the phone; null draws the plain "open it on your computer" line. */
    files: ChatFileOpener? = null,
    /** kosmos#8046 (audit item 1): the pictures of this chat's link preview cards; null draws cards without them. */
    previews: LinkPreviewPictures<ImageBitmap>? = null,
    /** kosmos#8046 slice C2: Send as a new message, on a phone-sent reply the Mac refused because its original is gone. */
    onSendAsNew: suspend (String) -> Unit = {},
    /** kosmos#8046 slice C2 part 3: toggle the person's reaction (emoji) on the agent's message at `at`. */
    onReact: (emoji: String, at: String) -> Unit = { _, _ -> },
    /** kosmos#8046 slice I: one read now, for a pull past the newest message; null offers no pull. The screen waits on
     *  it for the dots, in its own scope; the host runs the read itself in the poller's, so the chat closing or
     *  a recreation (or a typed search word, which makes a new list) ends the wait, never a read that may already have shown
     *  a message and not yet marked it seen. An open search row with nothing typed turns the pull off through `loaded`. */
    onPull: (suspend () -> Unit)? = null,
    /** kosmos#11478: this chat's /giphy preview; null leaves /giphy to go as words (a preview without its host). */
    gif: io.kosmos.app.board.GifPreviewer<android.graphics.drawable.Drawable>? = null,
    /** The preview's Send, with the GIF's copy: sent as a message carrying it; null when the chat took it,
     *  otherwise the line saying why not (Gifs.chatRefusal). */
    onSendGif: (attachment: String, text: String) -> String? = { _, _ -> io.kosmos.app.board.Gifs.sendFailed },
    modifier: Modifier = Modifier,
) {
    val p = chatPalette()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    // Taken again on a language change, which makes the activity again. The 12/24-hour setting and the time zone are not
    // configuration changes: they apply when the chat is next opened. Keyed on the languages, not the whole
    // configuration, so a rotation (handled in place since kosmos#11678) does not take it again.
    val locales = LocalConfiguration.current.locales
    val timeFormat = remember(context, locales) { android.text.format.DateFormat.getTimeFormat(context) }
    // One function per format, so the rows taking it can skip recomposing while the person types.
    val time: (Long) -> String = remember(timeFormat) { { ms: Long -> timeFormat.format(java.util.Date(ms)) } }
    var blocked by rememberSaveable { mutableStateOf<String?>(null) }   // kept across a rotation, as the draft is
    // kosmos#8046 audit item 7 (ChatView's search, kosmos#7089): the words, whether the row is open, and whether a message
    // went while searching. Kept across a rotation; gone when the chat closes (ChatView clears them on leaving).
    // Keyed on the session, as the draft is, so words can never carry into another agent's conversation.
    var query by rememberSaveable(session) { mutableStateOf("") }
    var searchOpen by rememberSaveable(session) { mutableStateOf(false) }
    var sentWhileSearching by rememberSaveable(session) { mutableStateOf(false) }
    var searchFocus by remember { mutableIntStateOf(0) }
    val searching = ChatSearch.searching(query)
    // Read when a GIF's post goes out, after its copy, not when Send was pressed: the search may have changed meanwhile.
    val searchingNow = androidx.compose.runtime.rememberUpdatedState(searching)
    val searchMode = searchOpen || searching
    val putSearchAway = { query = ""; searchOpen = false; sentWhileSearching = false }
    // Android Back puts the search away before it closes the chat: this handler is composed after ChatHost's own
    // (BackHandler(onClose)), so it wins while enabled; ChatHost's is the fallback once the search is away.
    BackHandler(enabled = searchMode, onBack = putSearchAway)
    // A conversation gone (a reset, the session handed back) takes the search with it, as on the iPhone. A rotation keeps
    // the thread (the poller outlives the screen), so the search stays. Put away also when no thread is read yet: after
    // the process is restarted, and when a read is refused before the first full read (the poller then holds none).
    val noThread = state.thread == null
    LaunchedEffect(noThread) { if (noThread) putSearchAway() }
    // kosmos#8046 slice C2 (kosmos#7083): the agent's message the next send answers, by its `at`, kept across a rotation as
    // the draft is. The strip goes when that message is no longer shown (the iPhone holds the row itself).
    // Saved under the opening (as kosmos#10334's saved list place, in the key itself: the inputs alone are not saved, so
    // a restore would hand the old value back), so a process restored with no draft does not bring back a strip over an
    // empty box on what is a fresh opening.
    var replyingAt by rememberSaveable(session, state.chatOpening, key = "chat-replying-" + session + "-" + state.chatOpening) {
        mutableStateOf<String?>(null)
    }
    val replying = remember(state.thread, state.earlier, replyingAt, session) {
        state.thread?.let { t -> Chat.replyTarget(state.earlier, t, replyingAt, session) }
    }
    // A conversation shown without that message (an earlier page closed, the window moved on) forgets it, so the strip
    // does not come back unasked if the message is shown again.
    // Keyed on the `at` it looked up, so a Reply chosen just after it was launched is never the one it clears.
    val lookedUp = replyingAt
    LaunchedEffect(replying, state.thread, lookedUp) {
        if (state.thread != null && lookedUp != null && replying == null && replyingAt == lookedUp) replyingAt = null
    }
    val field = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val view = androidx.compose.ui.platform.LocalView.current
    // Each Reply asks the box for the words next, two frames after it is chosen: from the long-press menu, the menu's own
    // window still has focus until it closes, and a keyboard asked for then may not show.
    var focusAsk by remember { mutableIntStateOf(0) }
    LaunchedEffect(focusAsk) {
        if (focusAsk == 0) return@LaunchedEffect
        androidx.compose.runtime.withFrameNanos { }
        androidx.compose.runtime.withFrameNanos { }
        // Throws when the box is not laid out (a Reply chosen as the chat leaves): then there is nothing to focus.
        try { field.requestFocus() } catch (e: IllegalStateException) { }
        keyboard?.show()
    }
    // As the board and the iPhone: Reply puts the strip up, says it (the iPhone's announcement; a live region on a
    // strip that has only just appeared is not announced), and the box takes the words next.
    val startReply: (Chat.Row) -> Unit = { row ->
        replyingAt = row.atRaw
        @Suppress("DEPRECATION") view.announceForAccessibility(Chat.replyingLine(row, name, session))
        focusAsk++
    }
    // kosmos#8046 audit item 8: the emoji panel, in the keyboard's place while open (ChatView's emojiOpen). Kept through a
    // rotation; a new opening of the chat starts with it closed (ChatView's onDisappear). Back closes it first: this is
    // composed after ChatHost's own Back, which closes the chat.
    var emojiOpen by rememberSaveable(state.chatOpening, key = "chat-emoji-" + state.chatOpening) { mutableStateOf(false) }
    BackHandler(enabled = emojiOpen) { emojiOpen = false }
    // kosmos#8046 item 8: speaking into the box (Dictation); anyone else changing the box stops it.
    val mic = rememberDictation(chatKey, scope, currentDraft) { onDraft(it); blocked = null }
    LaunchedEffect(draft) { mic.dictation.boxChanged(currentDraft()) }   // the box as it is now, not this frame's

    // The Composer's Send, named so Talk mode (kosmos#11691) sends through exactly the same path.
    val sendTyped: () -> Unit = {
        // Chat.submit (tested): the box as it is now, not as this composition drew it, so a second tap in the
        // same frame finds it already emptied and one message goes once. Started undispatched, so everything up
        // to the send itself happens inside this tap.
        scope.launch(start = kotlinx.coroutines.CoroutineStart.UNDISPATCHED) {
            // kosmos#11478: "/giphy <words>" opens the private preview instead of sending (Gifs.typed, tested).
            if (gif != null) when (val typed = io.kosmos.app.board.Gifs.typed(currentDraft())) {
                io.kosmos.app.board.Gifs.Typed.Words -> {}
                is io.kosmos.app.board.Gifs.Typed.Line -> { blocked = typed.text; return@launch }
                is io.kosmos.app.board.Gifs.Typed.Open -> { if (gif.open(typed.words)) { onDraft(""); blocked = null }; return@launch }
            }
            // The search's line only for a message that really went (ChatSearch.sending, tested).
            Chat.submit(currentDraft, { onDraft(it) }, onHoldForPress) { text ->
                mic.dictation.sending()
                ChatSearch.sending(searching, { sentWhileSearching = it }) {
                    Chat.sendAnswering(text, replying?.atRaw, currentDraft, { replyingAt }, { replyingAt = it }, onSend)
                }
            }?.let { blocked = it }
        }
    }
    // kosmos#11691: Talk mode, only in an agent's direct conversation (as the iPhone).
    // Keyed on the session, not on the agent's row, so a moment without the row in the Agents list does not end Talk.
    val talkHost = if (Agents.isAgentSession(session)) rememberTalk(session, state.thread, waiting, approval, draft, currentDraft, { onDraft(it); blocked = null }, sendTyped) { blocked != null } else null
    // One listener at a time: the Talk button lets dictation go before Talk starts; this catches any other way Talk comes on.
    val talkOn = talkHost?.talk?.on == true
    LaunchedEffect(talkOn) { if (talkOn) mic.dictation.reset() }
    DefaultServiceQuestion(mic, p)
    KeyboardLeftToTheChat()
    Column(modifier.fillMaxSize().background(p.ground).statusBarsPadding().imePadding()) {
        val header = Agents.chatHeader(agent, lost = state.notAnswering)
        // Nothing to search before a conversation is read.
        TopBar(name, header, p, onBack, onSearch = if (state.thread != null) ({ searchOpen = true; searchFocus++ }) else null, mute = mute,
            talk = talkHost?.let { h -> TalkToggle(h.talk.on) { if (!h.talk.on) mic.dictation.reset(); h.toggle(name) } })
        // The live region is the box, composed while there is a bell, so a note arrives as a change inside it.
        if (mute != null) Box(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
            mute.note?.let { MuteNoteLine(it, p, mute.onDismissNote) }
        }
        // The search field taking the keyboard closes the emoji panel, as the box does (agreed with Kano: wired by whichever
        // of the two rebased second).
        if (searchMode) Box(Modifier.onFocusChanged { if (it.hasFocus && emojiOpen) emojiOpen = false }) {
            ChatSearchBar(query, p, searchFocus, onQuery = { query = it; sentWhileSearching = false }, onPutAway = putSearchAway)
        }
        HorizontalDivider(color = p.separator, thickness = 0.5.dp)
        if (state.thread != null && (state.notAnswering || state.refused != null)) {
            Text(
                // A refusal over a conversation already shown is said too, in the Mac's own words.
                state.refused?.let(Chat::sentence) ?: Chat.notUpdatingLine(macName, state.lastChecked?.let(time)),
                color = p.secondary, fontSize = 13.sp,
                modifier = Modifier.fillMaxWidth().background(p.banner).padding(horizontal = 16.dp, vertical = 8.dp),
            )
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            // No earlier page while the row is open, by two guards on purpose: view hands over no pages (so none is drawn
            // or retried) and the load at the top is a no-op (so none is asked). Keep both.
            // While searching, the loaded rows the words match, with no earlier pages and no phone-sent bubbles
            // (ChatSearch.view, tested). Remembered, so typing in the composer does not filter every loaded row again.
            // A new list each time the matched words change (a search starting, ending or edited), so it opens at the
            // newest match: editing the words changes which rows are newest, which the list's own follow would read as a
            // new message (a false "New messages" capsule, or a jump). ChatView settles at the end on start and end too.
            val shown = remember(state, name, query, searchMode) { ChatSearch.view(state, name, query, searchMode) }
            val thread = shown.state.thread
            // tablelinks-8046: the chat's one sheet of a table message's links, held here, over the conversation and the
            // phone-sent bubbles drawn before one has loaded alike, so a table still sending has its links either way,
            // and a message leaving the screen, or a read replacing its row, cannot take the sheet away. Kept per chat, so
            // another agent's chat opening in this screen never shows the last one's links. Where it sits in the Box does
            // not matter: the sheet is a window of its own.
            val linksSheet = remember(name) { mutableStateOf<List<String>?>(null) }
            linksSheet.value?.let { urls -> key(urls) { TableLinks(urls, p, close = { linksSheet.value = null }) } }
            CompositionLocalProvider(LocalOpenLinks provides linksSheet) {
            when {
                thread != null -> key(ChatSearch.needle(query)) { Conversation(name, thread, shown.state, p, now, time, agentRunning, onRetryPending, onRetryRow, onDelete, onPress, clock,
                    waiting && shown.asking, approval, if (searchMode) ({}) else onEarlier, onRetryEarlier, working = header?.working == true, session = session,
                    loaded = shown.loaded, files = files, previews = previews, onReply = startReply, onSendAsNew = onSendAsNew, onReact = onReact,
                    onPull = onPull, onAnswer = onAnswer, onOpenBoard = onOpenBoard) }
                // A message sent before any conversation was read is still shown, with its not-sent line if it fails
                // (ChatView's pendingBubbles under the loading and failure states).
                else -> Column(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(1f).fillMaxWidth()) {
                        if (state.loading || state.signedOut) Loading(p)   // signed out: the host is handing back
                        else Failure(state.refused?.let(Chat::sentence) ?: Chat.unreachableTitle(macName), p, onOpenBoard)
                    }
                    // The same width as in Conversation, so a phone-sent bubble keeps its width when the conversation lands.
                    val maxWidth = (LocalConfiguration.current.screenWidthDp * if (LocalDensity.current.fontScale > 1.3f) 0.85f else 0.78f).dp
                    // Keyed, so an open long-press menu stays with its bubble when another settles or is deleted; scrolls, so
                    // several failed sends on a small screen all stay in reach.
                    Column(Modifier.heightIn(max = (LocalConfiguration.current.screenHeightDp * 0.5f).dp).verticalScroll(rememberScrollState())) {
                        for (pending in state.pending) key(pending.id) {
                            SentRow(pending, name, p, time, maxWidth, agentRunning, pending.id in state.retrying,
                                onRetry = { id -> scope.launch { onRetryPending(id) } }, onDelete = onDelete)
                        }
                    }
                }
            }
            }
            val read = state.thread
            if (read != null && read.rows.isEmpty() && state.pending.isEmpty()) Empty(name, p)
            else if (ChatSearch.nothingMatches(state, shown, query)) NoMatch(ChatSearch.noMatch(query), p)
        }
        // A press line (why a press did not go, or that it may have) is in the danger colour, under any other line.
        val note = blocked ?: state.note
        if (gif != null) GifPreviewCard(
            gif, GifColors(card = p.card, edge = p.separator, primary = p.primary, secondary = p.secondary, accent = p.send, onAccent = p.ground),
            // Whether it went is the chat's own answer at the tap (ChatPoller.queue), so nothing is asked beforehand.
            // Sent while searching, the new bubble can be filtered out, so it gets the search's line as a typed send does.
            onSend = { gif.send(blocked = { false }) { id, text -> onSendGif(id, text).also { if (ChatSearch.gifSentWhileSearching(searchingNow.value, it)) sentWhileSearching = true } } },
            onCancelled = { runCatching { field.requestFocus() } },
        )
        talkHost?.talk?.let { t -> if (t.on || t.note != null) TalkBar(t, name, p) }
        Composer(
            // A refusal and a press line first, never hidden (ChatView); then the search's line and the microphone's,
            // whichever is about what the person did last (ChatDictation.boxLine, tested).
            name = name, draft = draft, p = p,
            note = ChatDictation.boxLine(note, state.pressLine, ChatSearch.sentWhileSearching.takeIf { sentWhileSearching },
                ChatDictation.micLine(mic.dictation.state), mic.dictation.refusedSinceSend),
            noteDanger = note == null && state.pressLine != null,
            replying = replying?.let { Chat.replyingLine(it, name, session) }, onStopReplying = { replyingAt = null }, field = field,
            emojiOpen = emojiOpen, onEmojiOpen = { emojiOpen = it }, currentDraft = currentDraft,
            // The microphone is not offered while Talk mode holds it (kosmos#11691): one listener at a time.
            onDraft = { onDraft(it); blocked = null }, mic = mic.takeIf { !talkOn },
            onSend = {
                // Never in the moment after dictation ends (the arrow appears where Stop was). The busy check is a
                // backstop: the arrow is not drawn while dictating.
                if (mic.dictation.busy) { blocked = ChatDictation.sendStopDictating; return@Composer }
                if (!mic.dictation.sendTakes()) return@Composer
                sendTyped()
            },
        )
    }
}

/** kosmos#11691: the top bar's Talk button, on or off, and its press. */
internal class TalkToggle(val on: Boolean, val onClick: () -> Unit)

@Composable
private fun TopBar(name: String, header: Agents.ChatHeader?, p: ChatPalette, onBack: () -> Unit, onSearch: (() -> Unit)?, mute: ChatMute? = null, talk: TalkToggle? = null) {
    // At least 52 dp, and taller when large text needs it for the name and the status under it (measured: at 1.5x the
    // word reached the divider in a fixed 52 dp).
    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp).padding(horizontal = 4.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = "Back", onClick = onBack)
                .semantics { contentDescription = "Back" },
            contentAlignment = Alignment.Center,
        ) { Text("‹", color = p.link, fontSize = 30.sp) }
        // kosmos#8046 slice D: the status under the name, as ChatView's title (one heading for TalkBack, name then word).
        Column(Modifier.weight(1f).padding(end = 12.dp).semantics(mergeDescendants = true) { heading() }) {
            Text(name, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            if (header != null) Text(header.word, color = p.word(header.tone), fontSize = 12.sp, lineHeight = 15.sp,
                fontWeight = if (header.strong) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1,
                overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
        // kosmos#11485: before the magnifier, so search stays at the edge where it was.
        if (talk != null) TalkButton(p, talk.on, talk.onClick)
        if (mute != null) MuteButton(p, mute)
        if (onSearch != null) SearchButton(p, onSearch)
    }
}

/** No loaded row matches the words (ChatView's noMatch, the board's sentence), said by TalkBack as it appears. */
@Composable
private fun NoMatch(words: String, p: ChatPalette) {
    Text(words, color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = 60.dp)
            .semantics { liveRegion = LiveRegionMode.Polite })
}

@Composable
private fun Loading(p: ChatPalette) {
    Column(Modifier.fillMaxSize(), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        AndroidView(factory = { ctx -> SweepDots(ctx) })
        Spacer(Modifier.height(10.dp))
        Text(Chat.loadingLine, color = p.secondary, fontSize = 15.sp)
    }
}

@Composable
private fun Failure(title: String, p: ChatPalette, onOpenBoard: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(title, color = p.primary, fontSize = 17.sp, textAlign = TextAlign.Center)
        Spacer(Modifier.height(14.dp))
        Text(Chat.openOnBoardLine, color = p.link, fontSize = 15.sp,
            modifier = Modifier.clickable(role = Role.Button, onClick = onOpenBoard).padding(8.dp))
    }
}

@Composable
private fun Empty(name: String, p: ChatPalette) {
    Column(Modifier.fillMaxSize().padding(32.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(Chat.emptyTitle(name), color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
        Spacer(Modifier.height(6.dp))
        Text(Chat.emptyHint(name), color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center)
    }
}

/** One line of the list: a real row's item, or a phone-sent bubble. */
private sealed class Line {
    abstract val key: String
    data class Item(val item: Chat.Item) : Line() { override val key get() = item.id }
    data class Sent(val pending: Chat.Pending) : Line() { override val key get() = "pending|" + pending.id }
    /** A failed earlier page's line, at the very top (kosmos#8046 slice B). Its coming and going moves the lines below
     *  by one, which the anchor step counts ([Seen]). */
    data class EarlierFailed(val why: String) : Line() { override val key get() = "earlier|failed" }
}

/** A list item as the anchor step reads it from the layout. */
internal data class AnchorItem(val key: Any, val index: Int, val offset: Int, val size: Int)

/** What the anchor step does with the reader's place (kosmos#8046 slice B). */
internal sealed interface AnchorMove {
    /** Lines came or went above the anchor: put it back at [index], scrolled by [offset]; the lines moved by [shift]. */
    data class To(val index: Int, val offset: Int, val shift: Int) : AnchorMove
    /** The anchor's own line went (earlier pages dropped under it). */
    data object Gone : AnchorMove
    /** Nothing above it changed, or nothing is on screen to keep. */
    data object Stay : AnchorMove
}

/** kosmos#10334: the reader's place, saved with the screen beside the list's own index: the first message on screen
 *  ([key], [offset] px into it), whether the reader was at the newest message ([atEnd]) and the newest shown ([newest]). */
private class Place(var key: String? = null, var offset: Int = 0, var atEnd: Boolean = false, var newest: String? = null) {
    fun saved(): ArrayList<Any?> = arrayListOf(key, offset, atEnd, newest)
    companion object {
        fun from(s: ArrayList<Any?>) = Place(s[0] as? String, s[1] as? Int ?: 0, s[2] == true, s[3] as? String)
    }
}

/** kosmos#10334: the loose end test skips its [next] laid-out reading (a capsule kept or raised by a restore); [laidOut]
 *  once a layout has been read. Per opening. */
private class LooseSkip(var next: Boolean = false, var laidOut: Boolean = false)

/** kosmos#10334: whether a message to offer with the capsule came after [shown] (the newest shown before a restore), by
 *  the follow-down's own rule: not the person's own message settling, unless an agent row came after [shown]. */
internal fun cameMeanwhile(rows: List<Chat.Row>, shown: String?): Boolean {
    if (shown == null) return false
    val newestRow = rows.lastOrNull { it.atRaw != null } ?: return false
    if (newestRow.id == shown) return false
    val shownAt = rows.indexOfFirst { it.id == shown }
    val agentAfter = shownAt >= 0 && rows.drop(shownAt + 1).any { it.who == Chat.Who.AGENT }
    return !(newestRow.who == Chat.Who.PERSON && !agentAfter)
}

/** The first message on screen below [top] (never a day line nor the failed line): the reader's place. */
internal fun anchorItem(visible: List<AnchorItem>, top: Int): AnchorItem? =
    visible.firstOrNull { v -> (v.key as? String)?.let { it.startsWith("day|") || it.startsWith("earlier|") } == false && v.offset + v.size > top }

/** The anchor step's rule, apart from the list so it is tested (ChatAnchorTest): the anchor is the first item on screen
 *  below [top] that is a message (never a day line, which a page ending on the same day moves above its new rows, nor the
 *  failed line); it moves only when its index in [keys] changed. Its offset counts from the start of the list's content,
 *  as the scroll offset does, so -offset puts it back exactly. [replace]: an ask made from this same layout is still
 *  waiting (the list has not been laid out since), so the anchor is asked for again even where its index is unchanged,
 *  to replace an ask aimed at lines that are no longer there. */
internal fun anchorMove(visible: List<AnchorItem>, top: Int, keys: List<Any>, replace: Boolean = false): AnchorMove {
    val anchor = anchorItem(visible, top) ?: return AnchorMove.Stay
    val at = keys.indexOf(anchor.key)
    return when {
        at < 0 -> AnchorMove.Gone
        at != anchor.index || replace -> AnchorMove.To(at, -anchor.offset, at - anchor.index)
        else -> AnchorMove.Stay
    }
}

/** What the conversation remembers between compositions without drawing from it (kosmos#8046 slice B): the lines last
 *  laid out (any change runs the anchor step), whether a failed page's line shows, and the line count and last line's key
 *  at the last follow-down, kept in step as lines come above, and the scroll ask still waiting for a layout. */
private class Seen {
    var lines: List<Any>? = null; var failed = false; var shownCount = 0; var endKey: Any? = null
    /** kosmos#10334: the reader's message to put back after a restore, asked again at each new lines until lines change
     *  after a layout exists. */
    var restoreKey: String? = null
    /** The layout the last scroll ask was made from, the count it added and whether it was to the top: an ask waits for
     *  the next layout, so a step that still sees this layout replaces it. */
    var askedFrom: Any? = null; var askedShift = 0; var askedTop = false
}

/** Over the top of the chat while an earlier page loads (ChatView's earlierLoadingLine): the dots and the words, on a
 *  capsule of the ground colour, said as it shows. */
@Composable
private fun EarlierLoadingLine(p: ChatPalette, modifier: Modifier) {
    Row(modifier.padding(top = 6.dp).clip(RoundedCornerShape(50)).background(p.ground.copy(alpha = 0.92f))
        .padding(horizontal = 12.dp, vertical = 6.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        // The iPhone's SweepDots(size: 16, framesPerSecond: 15, stillWhenReduced: true), as the rooms' own line draws it.
        AndroidView(factory = { ctx -> SweepDots(ctx).apply { sizeDp = 16f; framesPerSecond = 15.0; stillWhenReduced = true } })
        Text(Chat.earlierLoadingLine, color = p.secondary, fontSize = 13.sp)
    }
}

/** A failed earlier page stands until Try again, in a line of its own so it lies over nothing (ChatView's
 *  earlierFailedLine). */
@Composable
private fun EarlierFailedLine(why: String, p: ChatPalette, onRetry: () -> Unit) {
    // Space below only, as the iPhone's (.padding(.bottom, 10)): it sits at the very top.
    Column(Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 10.dp), horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp)) {
        // Said as it shows, as the loading line is (the iPhone's says nothing; TalkBack would otherwise miss a failure at
        // the top of a list the reader is not on).
        Text(why, color = p.secondary, fontSize = 13.sp, lineHeight = 17.sp, textAlign = TextAlign.Center,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        Text("Try again", color = p.primary, fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.heightIn(min = 48.dp).clickable(role = Role.Button, onClick = onRetry).padding(horizontal = 12.dp)
                .wrapContentHeight())
    }
}

/** kosmos#8046 slice I: how much of a finger's drag past the end lifts the list (a bounce's resistance), so the iPhone's
 *  72 pt threshold takes about twice that much finger. */
private const val pullDrag = 0.5f

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun Conversation(
    name: String, thread: Chat.Thread, state: ChatPoller.State, p: ChatPalette, now: Long, time: (Long) -> String,
    agentRunning: Boolean, onRetryPending: suspend (String) -> Unit, onRetryRow: suspend (Chat.Row) -> Unit,
    onDelete: (String) -> Unit, onPress: (Chat.ChoiceOption, Chat.Choices) -> Unit, clock: () -> Long,
    waiting: Boolean, approval: Boolean, onEarlier: () -> Unit, onRetryEarlier: () -> Unit, working: Boolean = false,
    session: String = "",
    /** While the search row is open: the whole conversation as loaded, for reply lines (ChatSearch.Loaded). */
    loaded: ChatSearch.Loaded? = null,
    files: ChatFileOpener? = null,
    /** kosmos#8046 (audit item 1): the pictures of this chat's link preview cards; null draws cards without them. */
    previews: LinkPreviewPictures<ImageBitmap>? = null,
    onReply: (Chat.Row) -> Unit = {}, onSendAsNew: suspend (String) -> Unit = {},
    onReact: (emoji: String, at: String) -> Unit = { _, _ -> },
    /** kosmos#8046: the way-through button's action (ChatScreen's own onOpenBoard). */
    onOpenBoard: () -> Unit,
    onPull: (suspend () -> Unit)? = null,
    onAnswer: (String, String) -> Unit = { _, _ -> },
) {
    val scope = rememberCoroutineScope()
    // kosmos#10699: not while the search row is open: its list can leave rows out, so it cannot tell what came after one.
    val offered = if (loaded == null) Chat.offered(thread, state.pending, state.sending || state.pressing) else null
    // The buttons' own clock: read again when an armed choice or the answered lock runs out, so they come back on then
    // (ChatView's redraw(after:)), on the poller's own clock (the one that stamped them).
    // On the frame where armed or answered changes, choiceClock is still the old time until the effect runs: harmless,
    // since an earlier time reads as still armed or locked, and the effect moves it at once.
    var choiceClock by remember { mutableLongStateOf(clock()) }
    LaunchedEffect(state.armed, state.answered) {
        choiceClock = clock()
        while (true) {
            val at = Chat.choicesChangeAt(state.armed, state.answered, choiceClock) ?: break
            kotlinx.coroutines.delay(at - clock() + 50)
            choiceClock = clock()
        }
    }
    // The earlier pages loaded, then the latest read (kosmos#8046 slice B), then the sends not yet in it. A failed earlier
    // page says so in a line of its own at the very top, with Try again.
    val earlierFailed = state.earlier.because?.takeIf { !state.earlier.loading }
    val lines = remember(thread, state.earlier.open, state.earlier.rows, earlierFailed, state.pending, now) {
        listOfNotNull(earlierFailed?.let { Line.EarlierFailed(it) }) +
            Chat.items(Chat.shownRows(state.earlier, thread), now).map { Line.Item(it) } + state.pending.map { Line.Sent(it) }
    }
    val newestMineHere = remember(thread) { Chat.newestMineAt(thread.rows) }
    // While the search row is open, the normal view's: the filtered rows could make an older failed message the newest.
    val newestMine = if (loaded != null) loaded.newestMineAt else newestMineHere
    // kosmos#8046 slice C2: what a reply answers, read against the rows shown (earlier pages included), and which replies
    // sit right under their original so their line is left out on screen (ChatView's headFor and hiddenHeads).
    val shownRows = remember(thread, state.earlier.open, state.earlier.rows) { Chat.shownRows(state.earlier, thread) }
    val underOriginal = remember(shownRows) { Chat.repliesUnderOriginal(shownRows) }
    // While searching, no reply line is hidden: a filtered list puts rows next to each other that are not (ChatView).
    val headsHidden = if (loaded?.searching == true) emptySet() else underOriginal
    // Reply lines look their original up in the whole conversation as loaded, also while searching (ChatSearch.Loaded).
    val headRows = loaded?.rows ?: shownRows
    val olderLeft = loaded?.olderLeft ?: ChatSearch.olderLeft(state.earlier, thread)
    // Each reply's line, by row id, worked out once when what it reads changes (not per row on every composition).
    val heads = remember(shownRows, headRows, olderLeft, name, session) {
        shownRows.mapNotNull { r -> r.replyTo?.let { to -> Chat.replyHead(to, headRows, name, session, olderLeft)?.let { r.id to it } } }.toMap()
    }
    // The phone-sent replies' lines, drawn as their kept rows will draw them (ChatView's pendingHeadsHidden).
    val pendingHeads = remember(state.pending, headRows, olderLeft, name, session) {
        state.pending.mapNotNull { s -> s.replyTo?.let { to -> Chat.replyHead(to, headRows, name, session, olderLeft)?.let { s.id to it } } }.toMap()
    }
    // While searching none is hidden, as for the kept rows above.
    val pendingUnderOriginal = remember(state.pending, shownRows) { Chat.pendingRepliesUnderOriginal(state.pending, shownRows) }
    val pendingHeadsHidden = if (loaded?.searching == true) emptySet() else pendingUnderOriginal
    val list = rememberLazyListState()
    // Rows landing above the reader (an earlier page) keep the reader where they were: the first message on screen stays
    // where it was (the iPhone's anchorItem: never a day line, which a page ending on the same day moves above its new
    // rows). Asked once this composition is applied (a SideEffect runs before the frame's layout), so that layout already
    // places it; read from the layout before the rows came. A composition that is dropped asks nothing and moves no
    // bookkeeping, so the next one asks again. Bookkeeping only, so plain holders (a state would compose again).
    // Set once the open has settled at the newest message (the follow-down below). Until then that scroll owns the place:
    // the anchor step asks nothing, so it cannot cancel it (a request cancels a scroll in progress).
    var opened by rememberSaveable(state.chatOpening, key = "chat-opened-" + state.chatOpening) { mutableStateOf(false) }
    val seen = remember { Seen() }
    // kosmos#10334: the list saves its place by index, and an earlier page can land during a recreation (it runs in the
    // poller's scope, which outlives the activity), which would move that index under the reader. So the first message
    // on screen is saved by its key as well, read from the layout at the moment of saving, and put back on the first
    // composition after a restore (below). Keyed on the opening, as opened is.
    // Saved with it: whether the reader was at the newest message (then they are put back there, however the new shape
    // cuts the lines) and the newest message shown (one that came during the recreation is then offered with the capsule).
    val looseSkip = remember(state.chatOpening) { LooseSkip() }
    val place = rememberSaveable(state.chatOpening, key = "chat-place-" + state.chatOpening, saver = androidx.compose.runtime.saveable.Saver<Place, ArrayList<Any?>>(
        save = { held ->
            val info = androidx.compose.runtime.snapshots.Snapshot.withoutReadObservation { list.layoutInfo }
            // Saved again before a layout (a second recreation at once): nothing on screen to read, so what was held stands.
            if (info.totalItemsCount == 0) return@Saver held.saved()
            val at = anchorItem(info.visibleItemsInfo.map { AnchorItem(it.key, it.index, it.offset, it.size) }, info.viewportStartOffset)
            // The follow-down's own (loose) test: a reader it would follow down is followed back after the restore.
            val end = info.visibleItemsInfo.lastOrNull()?.let { it.index >= info.totalItemsCount - 2 } ?: true
            Place(at?.key as? String, -(at?.offset ?: 0), end, held.newest).saved()
        },
        restore = { Place.from(it) },
    )) { Place() }
    // Any change of the lines, not only of the first: a gap fill inserts rows in the middle, which can change the key of
    // the day line the reader is on (the list would then fall back to its index). A new line below moves nothing above.
    SideEffect {
        if (lines !== seen.lines) androidx.compose.runtime.snapshots.Snapshot.withoutReadObservation {
            val had = seen.lines
            seen.lines = lines
            val info = list.layoutInfo
            // Back after a recreation: the reader's message, by key, wherever lines that came meanwhile have put it. Asked
            // again at each new lines until lines change after a layout exists (a page landing before it moves the key's
            // index).
            if (had == null && opened && !place.atEnd) seen.restoreKey = place.key
            val key = seen.restoreKey
            if (key != null) {
                if (had != null && info.totalItemsCount > 0) {
                    seen.restoreKey = null
                } else {
                    val at = lines.indexOfFirst { it.key == key }
                    if (at >= 0) list.requestScrollToItem(at, place.offset)
                }
            }
            // requestScrollToItem moves the list at the next layout, not at once. So two compositions before one layout
            // both read the layout from before the first: the second replaces the first one's ask (and undoes its count)
            // rather than adding to it.
            val stale = info === seen.askedFrom
            val wasShift = seen.askedShift
            val keepAsk = { s: Seen, i: Any -> s.shownCount += wasShift; s.askedFrom = i; s.askedShift = wasShift }
            if (stale) seen.shownCount -= seen.askedShift
            // A failed page's line comes in at the very top, above what was the first line: the list would keep that line
            // where it was and leave the failure just above the screen. A reader at the top (in the layout they see) is
            // shown it, in place of the anchor step.
            val failedNew = earlierFailed != null && (!seen.failed || (stale && seen.askedTop))
            val failedShows = failedNew && info.visibleItemsInfo.firstOrNull()?.index == 0
            seen.failed = earlierFailed != null
            seen.askedFrom = null; seen.askedShift = 0; seen.askedTop = false
            if (had != null && opened) when (val move = anchorMove(info.visibleItemsInfo.map { AnchorItem(it.key, it.index, it.offset, it.size) },
                    info.viewportStartOffset, lines.map { it.key }, replace = stale)) {
                // Only when lines came or went above it (its index moved): a send or a new message below changes nothing.
                // Went: earlier pages dropped (the conversation moved under them), and the reader is kept where they were.
                // The offset is negative when the message sat below the top (a day line above it, as at the top of a chat):
                // the list then draws what is above it in that space, so the message stays exactly where it was.
                // An item's offset counts from the start of the list's content (after its top padding), as the scroll
                // offset does: so -offset puts it back exactly (viewportStartOffset is the padding, part of neither).
                is AnchorMove.To -> {
                    if (!failedShows) list.requestScrollToItem(move.index, move.offset)
                    // The lines counted at the last follow-down moved by as many: its "at the end" test counts them.
                    seen.shownCount += move.shift
                    seen.askedFrom = info; seen.askedShift = move.shift
                }
                // The reader's message itself went (they were reading earlier pages that were dropped): they are not at the
                // end, and the count is kept no higher than the lines there are.
                // A replaced ask (stale) is not replaced here: it still moves the list at the next layout, so its count is
                // kept (put back), and so is the layout it waits for.
                AnchorMove.Gone -> { if (stale) keepAsk(seen, info); seen.shownCount = minOf(seen.shownCount, lines.size) }
                AnchorMove.Stay -> if (stale) keepAsk(seen, info)
            }
            // Its coming or going moves the lines below by one: counted by the anchor step above, as any line above.
            if (failedShows) { list.requestScrollToItem(0); seen.askedFrom = info; seen.askedTop = true }
        }
    }
    // The top of the chat on screen: the page before it is owed, once the open has settled at the newest message.
    val topShown by remember { derivedStateOf { list.layoutInfo.visibleItemsInfo.firstOrNull()?.index == 0 } }
    val lineCount by rememberUpdatedState(lines.size)   // the newest count, for the effects below
    // The newest load: an effect started before the search row opened must not call the load it captured then.
    val currentOnEarlier by rememberUpdatedState(onEarlier)
    // Follow a new message down only when the reader was at the end before it came; otherwise offer the capsule. "At
    // the end" is measured against the count BEFORE the change: the layout may not be measured yet for the new count.
    val atEnd by remember { derivedStateOf { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index?.let { it >= list.layoutInfo.totalItemsCount - 2 } ?: true } }
    // Strictly at the end: the last line wholly on screen. It shows and clears the capsule after a follow that another
    // scroll took over, where the loose test above would miss a single new line.
    val lastShown by remember { derivedStateOf {
        val info = list.layoutInfo
        info.visibleItemsInfo.lastOrNull()?.let { it.index == info.totalItemsCount - 1 && it.offset + it.size <= info.viewportEndOffset - info.afterContentPadding + 1 } ?: true
    } }
    // Saved per opening of the chat (kosmos#10334): a recreation keeps them, with the list's own saved place; a new
    // opening, or the process started again, has another id, so nothing saved from before applies.
    var unseen by rememberSaveable(state.chatOpening, key = "chat-unseen-" + state.chatOpening) { mutableStateOf(false) }
    // The failed count too: a send turning failed adds its not-sent line, which follows down like any new line.
    // And the live question's key: buttons arriving on a row already shown (a reopen, or a read after one that took them
    // away) grow that row, which follows down like a new line when the reader was at the end.
    // And the line under the buttons (Sending..., Sent., the arm note, not sure): it grows the last row, so it follows too.
    // And waiting/approval: the agent starting to wait turns the newest ask's line into "Answer it on your computer.",
    // which can wrap onto a second line.
    // And the newest message's link card getting its picture (kosmos#8046): it lands after the row and grows it.
    val pictureStore = previews?.store?.collectAsState()
    val newestPreview = Chat.newestRow(thread)?.preview
    val newestPicture by remember(pictureStore, newestPreview) {
        derivedStateOf { LinkPreview.newestPictureKept(newestPreview, pictureStore?.value?.kept ?: emptyMap<String, Any>()) } }
    val follow = Chat.followKey(thread) + "|" + state.pending.size + "|" + state.pending.count { it.failed } + "|" +
        (Chat.liveChoices(thread)?.key ?: "") + "|" + waiting + "|" + approval + "|" + state.pressing + "|" + state.armed?.n + "|" + state.answered?.at + "|" + state.unsureKey +
        "|" + newestPicture
    var pendingCount by remember { mutableStateOf(state.pending.size) }
    var newestShown by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(follow) {
        if (lines.isEmpty()) return@LaunchedEffect
        // Back after a recreation (opened is saved, the bookkeeping is not): the restored place is the reader's, so this
        // run counts what is shown and follows nothing down, unless they were at the newest message (followed there).
        // A message newer than the one shown before it came meanwhile: offered with the capsule.
        if (opened && seen.endKey == null) {
            seen.shownCount = lines.size; seen.endKey = lines.last().key
            pendingCount = state.pending.size
            val newest = thread.rows.lastOrNull { it.atRaw != null }?.id
            val came = cameMeanwhile(thread.rows, place.newest)
            newestShown = newest; place.newest = newest
            // Followed back: what came is on screen, so no capsule unless the follow was taken over. Not followed: what
            // came is offered with it.
            if (place.atEnd) {
                if (!list.toTheEnd(lines.size - 1)) {
                    snapshotFlow { list.layoutInfo.totalItemsCount >= lines.size }.first { it }
                    unseen = !lastShown
                }
            } else if (came) {
                // Raised before the first layout: that layout's loose reading must not clear it either.
                unseen = true
                if (!looseSkip.laidOut) looseSkip.next = true
            }
            return@LaunchedEffect
        }
        val lastSeen = list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
        // Where the last line at the last follow is now: rows that came or went above it since (a page, a gap fill, a
        // reset) move it. If that line itself is gone (a re-read renumbered it), the count kept at the follow, as moved.
        val endAt = lines.indexOfFirst { it.key == seen.endKey }
        val wasAtEnd = lastSeen >= (if (endAt >= 0) endAt + 1 else seen.shownCount) - 2
        // The person's own send always follows down, wherever they had scrolled; only others' messages wait for them.
        val ownSend = state.pending.size > pendingCount
        // Only older rows added (the whole window landing under a first page): nothing new to offer.
        val newestRow = thread.rows.lastOrNull { it.atRaw != null }
        val newest = newestRow?.id
        // Nothing new to offer when only older rows came, or when the newest is the person's own (a send settling into
        // its row) and no agent row came after what was shown (an agent reply arriving beside a send from the computer).
        val shownAt = thread.rows.indexOfFirst { it.id == newestShown }
        val agentAfter = shownAt >= 0 && thread.rows.drop(shownAt + 1).any { it.who == Chat.Who.AGENT }
        val onlyOlder = opened && !ownSend && (newest == newestShown || (newestRow?.who == Chat.Who.PERSON && !agentAfter))
        seen.shownCount = lines.size
        seen.endKey = lines.last().key
        pendingCount = state.pending.size
        newestShown = newest
        place.newest = newest
        if (!opened || wasAtEnd || ownSend) {
            // From the lines, not the measured count: the layout may not have them yet. The person's drag or fling,
            // or the capsule's own scroll, can take this one over: then, once the new lines are laid out, the capsule
            // shows unless the last line is on screen, by the same test that clears it.
            val there = list.toTheEnd(lines.size - 1)
            opened = true; unseen = false
            if (!there) {
                // Ends when the lines are laid out, or with this effect when the next change arrives.
                snapshotFlow { list.layoutInfo.totalItemsCount >= lineCount }.first { it }
                unseen = !lastShown
            }
        }
        else if (!onlyOlder) unseen = true
    }
    // kosmos#10699: an agent's offered answers arriving on the newest message, already shown: a reader who was at the very
    // end is brought down to them. Not in the follow key: they go and come back with a missed read, and a reader part way
    // up a long reply must stay put. Read while composing, so from the layout without them; with a new line, the follow
    // above does it.
    val offerAtEnd = remember(offered?.rowId) { androidx.compose.runtime.snapshots.Snapshot.withoutReadObservation {
        list.layoutInfo.totalItemsCount > 0 && lastShown && seen.endKey == lines.lastOrNull()?.key
    } }
    LaunchedEffect(offered?.rowId) { if (offered != null && offerAtEnd) list.toTheEnd(lines.size - 1) }
    // The keyboard coming up shrinks the list from below: a reader who was at the end stays there (the iPhone keeps
    // the newest row in view too). "At the end" is the reading from before the shrink. Any shrink in place counts (the
    // not-answering banner too), and a reader inside a last bubble taller than the screen lands at its end, by the box.
    // "At the end" is the loose test the follow-down uses, so a reader one line short of the end is brought down too.
    // A change of width (a rotation or a split-screen resize, handled in place since kosmos#11678) wraps every message
    // again, so a reader at the end is followed there too: the list's width, and the screen's, which sets a bubble's
    // widest. ChatRotateFollowTest.
    val screenWide by rememberUpdatedState(LocalConfiguration.current.screenWidthDp)
    LaunchedEffect(list, state.chatOpening) {
        var viewportWas = 0
        var widthWas = 0
        var screenWas = 0
        var atEndWas = true
        snapshotFlow { Triple(list.layoutInfo.viewportEndOffset, list.layoutInfo.viewportSize.width, screenWide) to atEnd }
            .collect { (sizes, end) ->
                val (viewport, width, screen) = sizes
                val resized = viewport < viewportWas || (widthWas != 0 && width != widthWas) ||
                    (screenWas != 0 && screen != screenWas)
                val endBefore = atEndWas
                viewportWas = viewport; widthWas = width; screenWas = screen
                // A resize keeps the reading from before it: a rotation's sizes can come a frame apart, and the first frame
                // (a taller list, the bubbles not yet rewrapped) can show a reader a few messages up as at the end.
                atEndWas = if (resized) endBefore else end
                // A drag or fling refusing this scroll is caught in toTheEnd, so the watch carries on for the next resize.
                // After a follow the list is at the end, whatever was read before it: the keyboard's animation on Android
                // 15 shrinks the list over several frames, and the later frames are followed too (after a refused follow,
                // the next resize frame tries again, and the next reading that is not a resize decides).
                // Aimed at the newest line, measured or not yet, so a row arriving in the same frame is not left below (the
                // list clamps an index past its measured items).
                val last = maxOf(list.layoutInfo.totalItemsCount, lineCount) - 1
                if (resized && endBefore && opened && list.toTheEnd(last)) atEndWas = true
            }
    }
    // The capsule clears when either test turns true, each on its own (the strict one after a follow that a scroll took
    // over, while the loose one already reads true), and only from a layout: before the first one (as after a recreation)
    // both read "at the end" for want of any line. The loose one also skips the first layout after a restore, so a
    // reader near (not at) the end keeps a saved capsule.
    // Keyed on the opening, so each reads the state of the opening it serves.
    LaunchedEffect(state.chatOpening) {
        if (unseen) looseSkip.next = true
        // null before any layout; the first reading from a layout is skipped when a capsule was kept or raised by the
        // restore, whatever it says.
        snapshotFlow { if (list.layoutInfo.totalItemsCount == 0) null else atEnd }.collect {
            if (it == null) return@collect
            looseSkip.laidOut = true
            if (looseSkip.next) { looseSkip.next = false; return@collect }
            if (it) unseen = false
        }
    }
    LaunchedEffect(state.chatOpening) { snapshotFlow { lastShown && list.layoutInfo.totalItemsCount > 0 }.collect { if (it) unseen = false } }
    // kosmos#8046 slice B: the page before what is shown, when the top shows and after each answered read (a page owed
    // after a moved answer or a reopen waits for one), and after Try again. One frame first, so a page that just landed
    // (which moves the top away) is read from the layout that has it; the poller decides whether one is owed.
    LaunchedEffect(topShown, opened, state.earlier, state.lastChecked, state.fullRead) {
        if (!opened) return@LaunchedEffect
        androidx.compose.runtime.withFrameNanos { }
        if (list.layoutInfo.visibleItemsInfo.firstOrNull()?.index == 0) currentOnEarlier()
    }
    // Wider bubbles for large text, by the text size drawn: the app's own (LocalDensity under AppTextSize), not the
    // phone's alone.
    val maxWidth = (LocalConfiguration.current.screenWidthDp * if (LocalDensity.current.fontScale > 1.3f) 0.85f else 0.78f).dp

    // kosmos#8046 slice D: the working line's room, kept under the newest message whether or not it shows, so its coming
    // and going moves nothing (ChatView's endRoom: the line plus 10). One line of 13 sp at the drawn text size.
    val workingRoom = with(LocalDensity.current) { 18.sp.toDp() } + 10.dp
    // More's one sheet in this chat, held here (as the iPhone's MessageActionsHost holds its target), so a new message
    // moving its message off the screen, or a read replacing the row, cannot take it away mid-choice.
    val moreSheet = remember { mutableStateOf<MoreTarget?>(null) }
    // One message menu at a time in the chat, as the iPhone shows one sheet at a time (kosmos#8046 slice C); unlike its
    // sheet, a menu goes with its message (see LocalOpenMenu). A press that catches the list moving opens none.
    CompositionLocalProvider(LocalOpenMenu provides remember { mutableStateOf<Any?>(null) },
        LocalListMoving provides remember(list) { { list.isScrollInProgress } }, LocalOpenMore provides moreSheet) {
    moreSheet.value?.let { t -> key(t) { MoreReactions(t.mine, p, close = { moreSheet.value = null }, pick = t.react) } }
    // kosmos#8046 slice I: a pull up past the newest message reads now (ChatPull; the iPhone's EndPullDriver). Counted only
    // with the newest line wholly on screen and no search row open (the iPhone's endVisible && !searchMode).
    val pullNow by rememberUpdatedState(onPull)
    val loadedNow by rememberUpdatedState(loaded)
    val pull = remember { ChatPull() }
    // How far past the end the list is drawn lifted, in dp: drawn, never scrolled, so the reader's place is not written.
    // Read only inside layer and derived blocks below, so a drag redraws the lifted layer, never the list's composition
    // (the iPhone's "never draws the list again mid-pull").
    var pulled by remember { mutableFloatStateOf(0f) }
    var pullPhase by remember { mutableStateOf(pull.phase) }
    // The pull's read and the ease back, each the latest only: a new pull's read replaces an older one still out (the
    // iPhone's work?.cancel()), and a finger on the list stops the ease (it would write over the finger's moves).
    val pullJobs = remember { object { var read: kotlinx.coroutines.Job? = null; var ease: kotlinx.coroutines.Job? = null } }
    val pullHaptics = LocalHapticFeedback.current
    val density = LocalDensity.current
    val pullConnection = remember(pull, density) {
        fun moved(dragging: Boolean) {
            if (pull.moved(pulled, dragging)) pullHaptics.performHapticFeedback(HapticFeedbackType.TextHandleMove)
            pullPhase = pull.phase
        }
        fun end() {
            if (pull.ended()) { pullPhase = pull.phase; moved(dragging = false) }   // back at the end already: idle again
        }
        // Read when a pull moves or lets go, never in composition, so the end coming and going on screen while the reader
        // scrolls composes nothing.
        fun pullable() = pullNow != null && loadedNow == null && lastShown
        object : androidx.compose.ui.input.nestedscroll.NestedScrollConnection {
            /** The finger let go (or a scroll with no fling, a wheel's, ended with the list lifted): read if armed, and
             *  ease the lift back down. */
            fun letGo() {
                // A pull begun before a search opened or a new line took the end off screen reads nothing.
                if (!pullable()) pull.dropped()
                if (pull.released()) {
                    pullPhase = pull.phase
                    val read = pullNow
                    pullJobs.read?.cancel()
                    pullJobs.read = scope.launch {
                        val hold = launch { delay(ChatPull.longestHoldMs); end() }
                        val started = android.os.SystemClock.uptimeMillis()
                        // A failed read says what any failed read says (ChatPoller.readOnce); nothing more here. The read
                        // itself runs where the host puts it (the poller's scope), so this wait may end without ending it.
                        // A cancellation that is not this wait's own (the poller's scope ended under it: an account
                        // change with the chat open) is a read that failed, so the dots still go.
                        try { read?.invoke() } catch (_: kotlinx.coroutines.CancellationException) { ensureActive() } catch (_: Exception) { }
                        val rest = ChatPull.leastShowMs - (android.os.SystemClock.uptimeMillis() - started)
                        if (rest > 0) delay(rest)
                        hold.cancel(); end()
                    }
                } else pullPhase = pull.phase
                // Eased back down; the read goes on with the list at rest, as the iPhone holds no space either.
                pullJobs.ease?.cancel()
                pullJobs.ease = scope.launch {
                    animate(pulled, 0f) { v, _ -> pulled = v }
                    if (pull.phase != ChatPull.Phase.Refreshing) moved(dragging = false)
                }
            }
            // A finger bringing a lifted list back down lowers it first; the list scrolls only once it is down.
            override fun onPreScroll(available: Offset, source: NestedScrollSource): Offset {
                if (pulled <= 0f || available.y <= 0f || source != NestedScrollSource.UserInput) return Offset.Zero
                pullJobs.ease?.cancel()
                val dp = with(density) { available.y.toDp().value } * pullDrag
                val taken = minOf(dp, pulled)
                pulled -= taken
                moved(dragging = true)
                return Offset(0f, with(density) { (taken / pullDrag).dp.toPx() })
            }
            // What the list could not scroll past its end, from a finger: the list lifts by half of it, as a bounce does.
            override fun onPostScroll(consumed: Offset, available: Offset, source: NestedScrollSource): Offset {
                if (source != NestedScrollSource.UserInput || available.y >= 0f || !pullable()) return Offset.Zero
                // No new pull while a read is out or the list is coming back; a lift still easing down takes the drag
                // without growing, so the stretch is never drawn over it.
                if (pull.phase == ChatPull.Phase.Refreshing || pull.phase == ChatPull.Phase.Settling)
                    return if (pulled > 0f) Offset(0f, available.y) else Offset.Zero
                // This move lifts the list: the ease stops (it would write over the finger's).
                pullJobs.ease?.cancel()
                // At most twice the threshold, so a long drag never lifts the conversation off the screen.
                pulled = minOf(pulled + with(density) { (-available.y).toDp().value } * pullDrag, ChatPull.threshold * 2)
                moved(dragging = true)
                return Offset(0f, available.y)
            }
            override suspend fun onPreFling(available: Velocity): Velocity {
                if (pulled <= 0f && pull.phase != ChatPull.Phase.Armed) return Velocity.Zero
                letGo()
                return available   // no fling from a pull: the list stays where the reader had it
            }
        }
    }
    // A scroll that ends with the list still lifted and no ease under way (a wheel or trackpad sends no fling, so
    // onPreFling never comes) lets go too. After a finger's drag both may call it; the second is harmless (released()
    // reads only from Armed, so no second read starts; the ease restarts from where the list is), so do not guard it
    // in a way that could drop the real release.
    LaunchedEffect(list, pullConnection) {
        snapshotFlow { list.isScrollInProgress }.collect { moving ->
            if (!moving && pulled > 0f && pullJobs.ease?.isActive != true) pullConnection.letGo()
        }
    }
    // Booleans that change only when they flip, so the frames of a drag compose nothing.
    // A pull let go short of the threshold keeps its dots while the list eases back, fading with it, as the iPhone's
    // follow the offset; after a read (settling) they are gone at once.
    val dotsShown by remember { derivedStateOf { pullPhase == ChatPull.Phase.Refreshing ||
        (pullPhase != ChatPull.Phase.Settling && pulled > 0f) } }
    val dotsSeen by remember { derivedStateOf { dotsShown &&
        ChatPull.shown(pulled, pullPhase == ChatPull.Phase.Refreshing) >= ChatPull.seenAlpha } }
    Box(Modifier.fillMaxSize().clipToBounds().nestedScroll(pullConnection)) {
        LazyColumn(state = list, modifier = Modifier.fillMaxSize().noEmptyScrolls().graphicsLayer { translationY = -pulled.dp.toPx() },
            contentPadding = androidx.compose.foundation.layout.PaddingValues(top = 8.dp, bottom = workingRoom)) {
            items(lines, key = { it.key }) { line ->
                when (line) {
                    is Line.Item -> when (val it = line.item) {
                        is Chat.Item.Day -> Text(it.label, color = p.secondary, fontSize = 12.sp, fontWeight = FontWeight.Medium,
                            textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp))
                        is Chat.Item.Message -> {
                            val choices = Chat.choicesFor(it.row, thread)
                            if (choices != null) ChoicesView(it.row, choices, state, choiceClock, p, maxWidth, onPress)
                            else MessageRow(it, name, p, time, maxWidth, newestMine, state.flying,
                                asking = Chat.askingNow(it.row, thread.rows, waiting, approval), approval = approval,
                                head = heads[it.row.id],
                                headHidden = it.row.id in headsHidden,
                                reply = if (it.row.answerable(session)) it.row.let { r -> { onReply(r) } } else null,
                                react = if (it.row.answerable(session)) it.row.atRaw?.let { at -> { e: String -> onReact(e, at) } } else null,
                                onRetry = { r -> scope.launch { onRetryRow(r) } }, previews = previews, files = files, onOpenBoard = onOpenBoard)
                            offered?.takeIf { o -> o.rowId == it.row.id }?.let { o -> OfferedAnswers(o, p, maxWidth) { words -> onAnswer(o.rowId, words) } }
                        }
                    }
                    is Line.Sent -> SentRow(line.pending, name, p, time, maxWidth, agentRunning, line.pending.id in state.retrying,
                        onRetry = { id -> scope.launch { onRetryPending(id) } }, onDelete = onDelete,
                        head = pendingHeads[line.pending.id], headHidden = line.pending.id in pendingHeadsHidden,
                        onSendAsNew = { id -> scope.launch { onSendAsNew(id) } })
                    is Line.EarlierFailed -> EarlierFailedLine(line.why, p, onRetryEarlier)
                }
            }
        }
        if (state.earlier.loading) EarlierLoadingLine(p, Modifier.align(Alignment.TopCenter))
        // The dots in the room the pull opens under the newest message, resting in the working line's room while the read
        // is out; TalkBack hears them as "Refreshing", as the iPhone's. The working line goes while they can be seen (the iPhone's dotsUp).
        // The iPhone's SweepDots(size: 24, label: "Refreshing", scales: false, stillWhenReduced: true) (DotsRefresh.swift).
        if (dotsShown) AndroidView(factory = { ctx -> SweepDots(ctx).apply {
                sizeDp = 24f; scales = false; stillWhenReduced = true; label = Chat.refreshingLabel } },
            modifier = Modifier.align(Alignment.BottomCenter).size(24.dp).graphicsLayer {
                alpha = ChatPull.shown(pulled, pullPhase == ChatPull.Phase.Refreshing)
                // Centred in the room the pull opens, resting in the working line's room.
                translationY = -(maxOf(pulled.dp / 2, workingRoom / 2) - 12.dp).toPx()
            })
        if (working && !dotsSeen) WorkingLine(name, p, Modifier.align(Alignment.BottomStart))
        if (unseen) {
            // The ground colour on the link colour, as the send arrow: readable in dark mode too (white on the light blue is not).
            Text(Chat.newMessagesLine, color = p.ground, fontSize = 14.sp, fontWeight = FontWeight.Medium,
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp + workingRoom).clip(RoundedCornerShape(50))
                    .background(p.link).clickable(role = Role.Button) { scope.launch { list.animateScrollToItem(lines.size - 1) } }
                    .padding(horizontal = 14.dp, vertical = 7.dp))
        }
    }
    }
}

/**
 * kosmos#12087: answers "no" to an accessibility request to scroll by nothing. Before TalkBack puts its focus on a message
 * at the list's edge it asks for it to be shown in full. For a message with both ends off the screen Compose asks the list
 * to scroll by 0, and the list says it did, so TalkBack waits for a scroll that never comes. Every other request goes to
 * the list's own action, unchanged.
 */
private fun Modifier.noEmptyScrolls(): Modifier = semantics {
    // The list's own semantics are already in this configuration: an outer modifier's are applied after an inner one's.
    val own = (this as? androidx.compose.ui.semantics.SemanticsConfiguration)
        ?.getOrNull(androidx.compose.ui.semantics.SemanticsActions.ScrollBy)?.action ?: return@semantics
    scrollBy { x, y -> y != 0f && own(x, y) }
}

/**
 * kosmos#8046 slice D: "<dots> <name> is working" at the conversation's foot (ChatView's WorkingStrip), over the room
 * the list keeps there, on a ground that fades in above it so messages behind it fade out, never its words over theirs.
 * TalkBack hears the words only (the dots carry no label). Drawn only while the agent works.
 */
@Composable
private fun WorkingLine(name: String, p: ChatPalette, modifier: Modifier = Modifier) {
    Row(
        modifier.fillMaxWidth().semantics(mergeDescendants = true) {}
            .background(androidx.compose.ui.graphics.Brush.verticalGradient(0f to p.ground.copy(alpha = 0f), 0.45f to p.ground))
            .padding(start = 16.dp, end = 16.dp, top = 6.dp, bottom = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Sized by the app's text size, as the words are, so it never outgrows the room kept for the line.
        SweepRing(with(LocalDensity.current) { 12.sp.toDp() }, p.secondary)
        Text("$name is working", color = p.secondary, fontSize = 13.sp, lineHeight = 18.sp, maxLines = 1,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
    }
}

/** What one group of buttons shows now, decided by Chat.shownChoicesState (tested). */
private fun choicesState(
    c: Chat.Choices, state: ChatPoller.State, now: Long,
    part: Chat.ChoicesPart = Chat.ChoicesPart.Plain, among: List<Chat.ChoiceOption> = c.options,
): Chat.ChoicesState =
    Chat.shownChoicesState(c, state.pressing, state.sending, state.answered, state.armed, state.unsureKey, now, part, among)

/** ChatView.choicesView: the deny-only card, a permission's card (when its Allow and Deny are among the options), or a
 *  question's buttons. allow -1 on the deny-only card is no option's number, so "Allowed." never shows there. */
@Composable
private fun ChoicesView(
    row: Chat.Row, choices: Chat.Choices, state: ChatPoller.State, now: Long, p: ChatPalette, width: androidx.compose.ui.unit.Dp,
    onPress: (Chat.ChoiceOption, Chat.Choices) -> Unit,
) {
    when (val shape = Chat.shape(row, choices)) {
        is Chat.Shape.DenyOnly -> DenyOnlyCard(shape.deny, choicesState(choices, state, now,
            Chat.ChoicesPart.Main(allow = -1, deny = shape.deny.n), listOf(shape.deny)), p, width) { onPress(it, choices) }
        is Chat.Shape.Card -> PermissionCard(shape.perm, shape.buttons, choices.key,
            mainState = choicesState(choices, state, now, Chat.ChoicesPart.Main(shape.perm.allow, shape.perm.deny),
                listOf(shape.buttons.allow, shape.buttons.deny)),
            moreState = choicesState(choices, state, now, Chat.ChoicesPart.More, shape.buttons.more), p = p, width = width) { onPress(it, choices) }
        Chat.Shape.Question -> QuestionBubble(row.text, choices, choicesState(choices, state, now), p, width, onPress)
    }
}

/** The agent's bubble a question or card sits in: no tail, the agent's colour, at most the conversation's bubble width. */
@Composable
private fun AgentCard(p: ChatPalette, width: androidx.compose.ui.unit.Dp, modifier: Modifier = Modifier,
                      content: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    Box(modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 10.dp)) {
        Column(Modifier.widthIn(max = width).clip(RoundedCornerShape(18.dp)).background(p.agentBubble)
            .padding(horizontal = 14.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(10.dp), content = content)
    }
}

/** The line under a group of buttons: Sending…, Sent., Allowed., Denied., the arm note, or (danger) not sure or refused.
 *  Said aloud as it changes (the board's role="status"). */
@Composable
private fun ChoiceNote(s: Chat.ChoicesState, p: ChatPalette) {
    s.note?.let { Text(it, color = if (s.danger) p.danger else p.secondary, fontSize = 13.sp, lineHeight = 17.sp,
        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
}

/**
 * A permission prompt (ChatChoices.swift's PermissionCard): "Wants to <what>: <target>." with the what-words in the
 * danger colour for a delete, its own words, Allow and Deny at equal weight (gone once one went), the line under them,
 * and Show details: the reason, the detail (at most 14 lines, then it scrolls), and the other options with their own line.
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun PermissionCard(
    perm: Chat.Permission, card: Chat.CardButtons, key: String, mainState: Chat.ChoicesState, moreState: Chat.ChoicesState, p: ChatPalette,
    width: androidx.compose.ui.unit.Dp, onPress: (Chat.ChoiceOption) -> Unit,
) {
    // Per prompt: a new prompt on the same row starts closed (the row's list item can outlive one prompt).
    var details by remember(key) { mutableStateOf(false) }
    // The arm note can sit in Show details, so it opens when a choice there is armed.
    LaunchedEffect(moreState.armedN) { if (moreState.armedN != null) details = true }
    // Opened, the details grow the card downward, below the screen's edge when it is the newest row (the list keeps its
    // first line where it is): the whole card scrolls itself into view, its end included, so the tap visibly does
    // something.
    val shown = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
    LaunchedEffect(details) { if (details) { kotlinx.coroutines.delay(50); shown.bringIntoView() } }
    AgentCard(p, width, Modifier.bringIntoViewRequester(shown)) {
        val does = Chat.permissionDoes(perm.kind)
        val ask = buildAnnotatedString {
            append("Wants to ")
            withStyle(SpanStyle(color = if (perm.kind == "delete") p.danger else p.primary)) { append(does) }
            append((perm.target?.let { ": $it" } ?: "") + ".")
        }
        Text(ask, color = p.primary, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { contentDescription = Chat.permissionAsk(perm) })
        perm.says?.let { Text("It says: $it", color = p.secondary, fontSize = 16.sp, lineHeight = 21.sp) }
        // A traversal group, not a label: a label of its own would be one more TalkBack stop before Allow and Deny (the
        // iPhone's .contain labels the group without a stop).
        if (!mainState.settled) Row(Modifier.fillMaxWidth().semantics { isTraversalGroup = true },
            horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            ChoiceButton(card.allow, mainState, p, fill = true, onPress, caption = "Allow", spoken = "Allow, $does",
                modifier = Modifier.weight(1f))
            ChoiceButton(card.deny, mainState, p, fill = true, onPress, caption = "Deny", spoken = "Deny", modifier = Modifier.weight(1f))
        }
        ChoiceNote(mainState, p)
        Row(Modifier.heightIn(min = 44.dp).clickable(role = Role.Button) { details = !details }
            // Said as "Show details" and its state: the arrow is drawn, not read ("up-pointing small triangle").
            .clearAndSetSemantics { contentDescription = "Show details"; role = Role.Button
                stateDescription = if (details) "Open" else "Closed" },
            verticalAlignment = Alignment.CenterVertically) {
            Text("Show details " + if (details) "\u25B4" else "\u25BE", color = p.secondary, fontSize = 13.sp)
        }
        if (details) Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            perm.reason?.let { Text(it, color = p.secondary, fontSize = 13.sp, lineHeight = 17.sp) }
            perm.detail?.let {
                // At most 14 lines, then it scrolls (the spec): 14 lines of 17sp, read at the text size drawn, plus the box's
                // own padding.
                val most = with(LocalDensity.current) { (17.sp * 14).toDp() } + 16.dp
                Box(Modifier.fillMaxWidth().heightIn(max = most).clip(RoundedCornerShape(8.dp)).background(p.sunk)
                    .verticalScroll(rememberScrollState()).padding(horizontal = 10.dp, vertical = 8.dp)) {
                    Text(it, color = p.primary, fontSize = 13.sp, lineHeight = 17.sp, fontFamily = FontFamily.Monospace)
                }
            }
            if (card.more.isNotEmpty()) {
                // kosmos#10329 review (Kano): named for TalkBack, as the iPhone's "Other choices" group.
                ChoiceButtons(card.more, moreState, p, groupLabel = Chat.otherChoices, onPress = onPress)
                ChoiceNote(moreState, p)
            }
        }
    }
}

/** kosmos#8952 slice (c): a permission too long to show here in full. Nobody approves what they cannot read, so Yes stays
 *  on the computer; refusing is safe, so Deny works here (ChatChoices.swift's DenyOnlyCard). */
@Composable
private fun DenyOnlyCard(deny: Chat.ChoiceOption, s: Chat.ChoicesState, p: ChatPalette, width: androidx.compose.ui.unit.Dp,
                         onPress: (Chat.ChoiceOption) -> Unit) {
    AgentCard(p, width) {
        Text(Chat.denyOnlyAsk, color = p.primary, fontSize = 16.sp, lineHeight = 21.sp, fontWeight = FontWeight.SemiBold)
        Text(Chat.denyOnlyYesNote, color = p.secondary, fontSize = 16.sp, lineHeight = 21.sp)
        if (!s.settled) ChoiceButton(deny, s, p, fill = true, onPress, caption = "Deny", spoken = "Deny")
        ChoiceNote(s, p)
    }
}

/**
 * The options, wrapping like words; one per line, full width, at large text sizes. With a [groupLabel] (ChatChoices.swift's
 * groupLabel) TalkBack reads that name once, as its own stop, before the options: a 1 dp line that only speaks (why a
 * line and not a label on the group: .claude/plans/choicesname-8046.md). The permission card's other options take that
 * stop (kosmos#10329 review); a question's buttons and Allow/Deny do not.
 */
@Composable
private fun ChoiceButtons(options: List<Chat.ChoiceOption>, s: Chat.ChoicesState, p: ChatPalette, groupLabel: String? = null,
                          onPress: (Chat.ChoiceOption) -> Unit) {
    if (groupLabel == null) ChoiceButtonsLaidOut(options, s, p, onPress)
    else Column(Modifier.semantics { isTraversalGroup = true }) {
        Box(Modifier.fillMaxWidth().height(1.dp).semantics { contentDescription = groupLabel })
        ChoiceButtonsLaidOut(options, s, p, onPress)
    }
}

/** The options themselves: wrapping like words, or one per line, full width, at large text sizes. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ChoiceButtonsLaidOut(options: List<Chat.ChoiceOption>, s: Chat.ChoicesState, p: ChatPalette,
                                 onPress: (Chat.ChoiceOption) -> Unit) {
    if (LocalDensity.current.fontScale > 1.3f) Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (o in options) ChoiceButton(o, s, p, fill = true, onPress)
    } else FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        for (o in options) ChoiceButton(o, s, p, fill = false, onPress)
    }
}

/**
 * A question: its words, then its options as buttons, all in one agent bubble, and the line under them (Sending…,
 * Sent., the arm note, or not sure in the danger colour), as ChatChoices.swift's QuestionBubble. No tail: a question
 * stands alone. At large text sizes the buttons go one per line, full width.
 */
@Composable
private fun QuestionBubble(
    text: String, choices: Chat.Choices, s: Chat.ChoicesState, p: ChatPalette, width: androidx.compose.ui.unit.Dp,
    onPress: (Chat.ChoiceOption, Chat.Choices) -> Unit,
) {
    val uris = LocalUriHandler.current
    val open = remember(uris) { { url: String -> try { uris.openUri(url) } catch (e: Exception) { } } }
    AgentCard(p, width) {
        Text(messageText(text, p, open), color = p.primary, fontSize = 16.sp, lineHeight = 21.sp)
        ChoiceButtons(choices.options, s, p) { onPress(it, choices) }
        ChoiceNote(s, p)
    }
}

/**
 * kosmos#10699: the answers an agent offered on its reply, one under another so a long one stays readable (the iPhone's
 * ReplyOptionsView). TalkBack reads "Answers" once before them, by a 1 dp line that only speaks, as [ChoiceButtons].
 */
@Composable
internal fun OfferedAnswers(offered: Chat.Offered, p: ChatPalette, maxWidth: androidx.compose.ui.unit.Dp, onPress: (String) -> Unit) {
    val shape = RoundedCornerShape(10.dp)
    Column(Modifier.padding(start = 12.dp, end = 12.dp, top = 5.dp, bottom = 2.dp).widthIn(max = maxWidth).semantics { isTraversalGroup = true },
        verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Box(Modifier.fillMaxWidth().height(1.dp).semantics { contentDescription = "Answers" })
        for (words in offered.options) {
            Box(Modifier.heightIn(min = 48.dp).alpha(if (offered.off) 0.5f else 1f).clip(shape).background(p.card).border(1.dp, p.optionStroke, shape)
                .clickable(enabled = !offered.off, role = Role.Button, onClickLabel = "send this answer") { onPress(words) }
                .padding(horizontal = 14.dp, vertical = 10.dp), contentAlignment = Alignment.CenterStart) {
                Text(words, color = p.primary, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

/** One option: its number in the secondary colour, then its words (or a card's [caption], Allow or Deny, in their place);
 *  a 2 dp edge while armed; off (half seen) while the buttons are off. TalkBack hears [spoken]: the option's words, or the
 *  card's. */
@Composable
private fun ChoiceButton(
    o: Chat.ChoiceOption, s: Chat.ChoicesState, p: ChatPalette, fill: Boolean, onPress: (Chat.ChoiceOption) -> Unit,
    caption: String? = null, spoken: String = o.label, modifier: Modifier = Modifier,
) {
    val armed = s.armedN == o.n
    val shape = RoundedCornerShape(10.dp)
    val words = if (caption != null) AnnotatedString(caption)
        else buildAnnotatedString { withStyle(SpanStyle(color = p.secondary)) { append("${o.n} ") }; append(o.label) }
    Box(
        (if (fill) modifier.fillMaxWidth() else modifier).heightIn(min = 44.dp).alpha(if (s.off) 0.5f else 1f).clip(shape)
            .background(p.card).border(if (armed) 2.dp else 1.dp, if (armed) p.primary else p.optionStroke, shape)
            // The lasting hint is what TalkBack says after "double-tap to" (iOS's accessibilityHint), not part of the name.
            .clickable(enabled = !s.off, role = Role.Button,
                onClickLabel = if (o.lasting) "choose. It changes what the agent may do from now on, so it needs a second double-tap within 15 seconds" else null) { onPress(o) }
            .semantics {
                contentDescription = spoken
                if (armed) stateDescription = "Armed"
            }
            .padding(horizontal = 14.dp, vertical = 7.dp),
        contentAlignment = if (caption != null) Alignment.Center else Alignment.CenterStart,
    ) { Text(words, color = p.primary, fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold) }
}

@Composable
private fun MessageRow(
    item: Chat.Item.Message, name: String, p: ChatPalette, time: (Long) -> String, maxWidth: androidx.compose.ui.unit.Dp,
    newestMine: String?, flying: Set<String>, asking: Boolean = false, approval: Boolean = false,
    head: Chat.ReplyHead? = null, headHidden: Boolean = false, reply: (() -> Unit)? = null,
    /** kosmos#8046 slice C2 part 3: toggles a reaction, where the message takes them (the agent's own); null elsewhere. */
    react: ((String) -> Unit)? = null, onRetry: (Chat.Row) -> Unit,
    files: ChatFileOpener? = null,
    /** kosmos#8046 (audit item 1): the pictures of this chat's link preview cards; null draws cards without them. */
    previews: LinkPreviewPictures<ImageBitmap>? = null,
    /** kosmos#8046: opens this agent's chat on the computer's board, for a way-through row that is a button. */
    onOpenBoard: () -> Unit,
) {
    val r = item.row
    val top = if (item.firstOfRun) 8.dp else 2.dp
    when {
        // kosmos#8046 slice E1: a row with files the board names by its own routes draws them as cards (FilesBubble):
        // its words in a bubble when they say more than the file names (ChatFiles.wordsShown), then one card each.
        r.wayThrough == Chat.WayThrough.ATTACHMENT && r.files.isNotEmpty() && files != null && r.who != Chat.Who.KOSMOS -> {
            val mine = r.who == Chat.Who.PERSON
            Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = top),
                horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
                // What it answers, on a message with files too (the iPhone's FilesBubble row, kosmos#7083). Its own TalkBack
                // stop, as on any message here (a text row's too): the iPhone puts these words in the files bubble's one
                // label, and Android keeps the reply line out of its files label (Chat.filesRowSpoken) as it does for text.
                head?.let { ReplyHeadLine(it, hidden = headHidden, p, maxWidth) }
                val words = ChatFiles.wordsShown(r.text, r.files)
                // Who sent them and when, as the iPhone's files bubble label: on the words when they are drawn, else
                // first on the first card (each card stays its own stop with its own actions; see the plan).
                val saidAt = r.at?.let(time)
                val spoken = remember(mine, name, saidAt, words, r.files.size, r.notSent, r.because) {
                    Chat.filesRowSpoken(mine, name, saidAt, words, r.files.size, r.notSent, r.because) }
                // E1's follow-up: one long-press menu for the words and the cards together, as the iPhone's FilesBubble
                // sheet: the quick reactions and Reply on the agent's own, then Copy text of the words shown (none for files
                // alone). A long press on a card opens the menu, never the file (longPressFirst takes the rest of the
                // press); a tap still opens it. For TalkBack the actions are on the words and on every card. The reply
                // line above stays outside it, as on a text message.
                CopyMenu(r.id, Chat.copyTextOfFiles(r), p, reply, react, r.reactions, atPress = true,
                    links = remember(words) { ChatMarkdown.tableMessageLinks(words) }) { actions, cardActions ->
                    Column(horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
                        // Words of only spaces draw no bubble (an empty one would be a stop with nothing in it).
                        if (words.isNotBlank()) {
                            Bubble(words, mine, p, maxWidth, lastOfRun = false,
                                actions = Modifier.menuActions(actions), spoken = spoken)
                            // kosmos#8046 (audit item 1): a link in the words keeps its card here too, under the words as the
                            // iPhone's ChatBubble draws it for a file row with words.
                            r.preview?.let { pv ->
                                LinkPreviewUnder(pv, previews, maxWidth, LinkPreviewColors(p.card, p.separator, p.primary, p.secondary),
                                    modifier = Modifier.padding(top = 2.dp))
                            }
                            Spacer(Modifier.height(6.dp))
                        }
                        // Every card takes the reactions and Reply (Chat.cardItems); Copy text stays on the words.
                        FileCards(r.files, files, mine, p, maxWidth, cardActions, lead = if (words.isBlank()) spoken else null)
                    }
                }
                // Its reactions under the cards, as the iPhone's FilesBubble row (a tap toggles on the agent's own).
                if (r.reactions.isNotEmpty()) ReactionPills(r.reactions, p, react, trailing = mine)
                // Said in the label above (on the words or the first card), so not read again.
                if (item.lastOfRun) r.at?.let { Text(time(it), color = p.secondary, fontSize = 11.sp,
                    // The tag only lets a test find the cleared line; TalkBack is given nothing for it.
                    modifier = Modifier.padding(top = 3.dp, start = 6.dp, end = 6.dp).clearAndSetSemantics { testTag = ChatFiles.timeLineTag }) }
                // Said in the label too (the not-sent words and why), as the iPhone hides this line, so heard once.
                r.notSent?.let { w ->
                    Text(w + (r.because?.let { ": $it" } ?: ""), color = p.secondary, fontSize = 12.sp,
                        modifier = Modifier.padding(top = 2.dp, start = 6.dp, end = 6.dp).clearAndSetSemantics { testTag = ChatFiles.notSentLineTag })
                }
            }
        }
        r.who == Chat.Who.KOSMOS && r.wayThrough == null -> Text(r.wake?.let { Chat.wakeLine(it, name) } ?: r.text, color = p.secondary, fontSize = 13.sp,
            textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 6.dp))
        // A question or permission with no buttons says where to answer while the agent waits on it (Chat.askingNow).
        // kosmos#8046: a file or unsent words is a button that opens this agent's chat on the computer's board (the
        // iPhone's WayThroughRow), named for TalkBack in the iPhone's words; a question or permission opens nothing.
        r.wayThrough != null -> {
            val way = Chat.wayShown(r.wayThrough, asking, approval)
            val line = Chat.wayThroughLine(way, name, open = asking)
            val spoken = Chat.wayThroughSpoken(way, name)
            if (spoken != null) {
                // The iPhone's pill: the card fill with its hairline edge (light only), the words, then an arrow for "opens
                // elsewhere" (the iPhone's board icon). TalkBack hears only `spoken`, once, as a button: the arrow is not
                // read. One element in Material's IconButton order: the minimum size first reserves a 48dp tap area and
                // centres the pill in it, so the pill and its press highlight keep the pill's size. (Where TalkBack draws
                // its focus box, the pill or the 48dp area, was not seen on a device.)
                val shape = RoundedCornerShape(12.dp)
                val edge = p.pillStroke
                Box(Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 2.dp), contentAlignment = Alignment.Center) {
                    Box(Modifier.minimumInteractiveComponentSize()
                        .clip(shape).background(p.card)
                        .then(if (edge != null) Modifier.border(0.5.dp, edge, shape) else Modifier)
                        .clickable(role = Role.Button, onClickLabel = "Open", onClick = onOpenBoard)
                        // The tap is set inside as well (as ChatFileCards), so clearing the semantics never drops it for TalkBack.
                        .clearAndSetSemantics { contentDescription = spoken; role = Role.Button; onClick(label = "Open") { onOpenBoard(); true } }
                        .padding(horizontal = 12.dp, vertical = 9.dp)) {
                        Text(WayThroughText.drawn(way, line, name, SpanStyle(fontWeight = FontWeight.SemiBold, color = p.askedWord)),
                            color = p.secondary, fontSize = 13.sp, textAlign = TextAlign.Start)
                    }
                }
            } else {
                Text(line, color = p.secondary, fontSize = 13.sp,
                    textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(horizontal = 32.dp, vertical = 6.dp))
            }
        }
        else -> {
            val mine = r.who == Chat.Who.PERSON
            Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = top),
                horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
                head?.let { ReplyHeadLine(it, hidden = headHidden, p, maxWidth) }
                // TalkBack reads who wrote it and when with the words (kosmos#8046), on the bubble's own text node, so
                // its actions and each link's entry stay; the time line under it is then not read again. Every message
                // with a time says it, also inside a run where only the last one draws it (as the iPhone).
                val saidAt = r.at?.let(time)
                val spoken = remember(mine, name, saidAt, r.text) { Chat.bubbleSpoken(mine, name, saidAt, r.text) }
                CopyMenu(r.id, Chat.copyText(r), p, reply, react, r.reactions,
                    links = remember(r.text) { ChatMarkdown.tableMessageLinks(r.text) }) { actions, _ ->
                    // CopyMenu offers a table message's links with its other actions; the bubble offers none itself.
                    Bubble(r.text, mine, p, maxWidth, lastOfRun = item.lastOfRun, actions = Modifier.menuActions(actions), spoken = spoken)
                }
                // kosmos#8046 (audit item 1): the link's preview under the bubble (the iPhone's LinkPreviewCard), its own
                // TalkBack stop, as a file card is (the bubble's words stay who, when and the text).
                r.preview?.let { pv ->
                    LinkPreviewUnder(pv, previews, maxWidth, LinkPreviewColors(p.card, p.separator, p.primary, p.secondary),
                        modifier = Modifier.padding(top = 2.dp))
                }
                if (r.reactions.isNotEmpty()) ReactionPills(r.reactions, p, react, trailing = mine)
                if (item.lastOfRun) r.at?.let { Text(time(it), color = p.secondary, fontSize = 11.sp,
                    modifier = Modifier.padding(top = 3.dp, start = 6.dp, end = 6.dp).clearAndSetSemantics { }) }
                val failed = Chat.failedLine(r, newestMine, flying = r.atRaw in flying)
                if (failed != null) FailedLineView(failed, p) { onRetry(r) }
                else r.notSent?.let { words ->
                    Text(words + (r.because?.let { ": $it" } ?: ""), color = p.secondary, fontSize = 12.sp,
                        modifier = Modifier.padding(top = 2.dp, start = 6.dp, end = 6.dp))
                }
            }
        }
    }
}

/**
 * kosmos#8046 slice C2: the line over a message that answers another (the iPhone's ReplyHeadLine): who and the first line
 * of what it answers, two lines at most, after a bar. TalkBack reads "Answers Dana: ..." as its own stop just before the
 * bubble (the iPhone puts the words in the bubble's own label; here the line is its own stop by design, and the bubble's
 * label says only who, when and the words). A reply right under its original has no line on screen
 * ([hidden]); TalkBack still hears it, from a 1 dp line that only speaks.
 */
@Composable
private fun ReplyHeadLine(head: Chat.ReplyHead, hidden: Boolean, p: ChatPalette, maxWidth: androidx.compose.ui.unit.Dp) {
    val words = Chat.replyHeadWords(head)
    if (hidden) {
        Box(Modifier.width(maxWidth).height(1.dp).clearAndSetSemantics { contentDescription = words })
        return
    }
    val bar = p.separator
    Text(Chat.replyHeadShown(head), color = p.secondary, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 2,
        overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
        modifier = Modifier.widthIn(max = maxWidth).padding(start = 6.dp, end = 6.dp, bottom = 3.dp)
            // On the leading edge, as the iPhone's overlay: the right one in a right-to-left language.
            .drawBehind {
                val w = 2.dp.toPx()
                val x = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - w else 0f
                drawRect(bar, topLeft = androidx.compose.ui.geometry.Offset(x, 0f), size = androidx.compose.ui.geometry.Size(w, size.height))
            }
            .padding(start = 8.dp).clearAndSetSemantics { contentDescription = words })
}

/** kosmos#8046 slice C: a kept message's long press offers Copy text ([text]: for a bubble [Chat.copyText], the text as
 *  the Mac holds it; for file cards [Chat.copyTextOfFiles], the words shown above them), as the iPhone's sheet does for
 *  any message, and on the agent's own messages the quick reactions ([react], slice C2 part 3) with More after them (the
 *  chat's sheet of the 80, audit item 8) and Reply ([reply], part 2); Delete is a later slice. Which items, and in what
 *  order, is [Chat.menuItems] (tested). The menu takes only the long press: a tap belongs to the content (nothing on a
 *  bubble, which is not announced as a button; a file card opens its file). For TalkBack the items are custom actions
 *  wherever [content] puts them: on a bubble's own text element, which keeps each link's own entry (MessageRow gives
 *  that element a label: who, when and the words), or inside each file card's cleared semantics. A bubble holding a
 *  table is the exception (slice H): it merges into one item with its pieces cleared, so its links come here as [links],
 *  offered as one action that opens them all in a sheet (tablelinks-8046), instead of their own entries. */
@Composable
private fun CopyMenu(
    key: String, text: String?, p: ChatPalette, reply: (() -> Unit)? = null,
    /** kosmos#8046 slice C2 part 3: the quick reactions at the menu's top, the person's own ([pills] marked) taken off by a tap. */
    react: ((String) -> Unit)? = null, pills: List<Chat.Reaction> = emptyList(),
    /** For file cards, whose own tap opens a file: the menu opens where the finger is, not under the whole of [content]
     *  (a press on the first of several cards would otherwise open it below the last, filemenu review 2), and the long
     *  press is taken even when no item is offered, so a hold on a card never opens its file (the iPhone's sheet always
     *  takes the long press; filemenu review 7). TalkBack reads the words in the cards' order. Text bubbles keep their
     *  menu under the bubble. */
    atPress: Boolean = false,
    /** kosmos#8046 slice H: the links of a message whose bubble is one TalkBack item (one with a table, whose own link
     *  stops are cleared with its pipes), offered after Copy text as one action, "Links in this message", that opens
     *  them in a sheet, each link its own stop (tablelinks-8046: an action each would pass Android's limit of custom
     *  actions on one element, and links past it could not be reached at all). */
    links: List<String> = emptyList(),
    /** The menu's actions for TalkBack: [actions] for the element that reads the message ([menuActions] on a bubble), in
     *  [Chat.actionOrder] ([Chat.filesWordsOrder] above file cards); [cardActions] for each file card, which sets them inside its own cleared semantics, in
     *  [Chat.cardItems]. Both empty when no menu is offered. */
    content: @Composable (actions: List<CustomAccessibilityAction>, cardActions: List<CustomAccessibilityAction>) -> Unit,
) {
    // One shape with or without a menu, so a row whose text comes or goes keeps its bubble's state.
    val menu = rememberMenu(key)
    // More's sheet (the iPhone's sheet at full height): opened from the menu's quick row, or by TalkBack's action, and
    // held by the chat (LocalOpenMore). Not kept through a recreation (a text-size change), as the long-press menu
    // is not either.
    val moreSheet = LocalOpenMore.current
    // Offered when any item is: a message of only files has nothing to copy but takes Reply and the reactions (E1's
    // follow-up). A row that loses all of them closes its menu, so it does not come back by itself.
    val items = Chat.menuItems(text, reply = reply != null, react = react != null)
    val offered = items.isNotEmpty()
    if (!offered) SideEffect { menu.close() }
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    val haptics = LocalHapticFeedback.current
    // More needs the room, so it lowers the keyboard first, as the iPhone's does (MessageActionsHost).
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    val openMore = {
        if (react != null && moreSheet != null) {
            keyboard?.hide(); focusManager.clearFocus()
            moreSheet.value = MoreTarget(pills.filter { it.mine }.map { it.emoji }.toSet(), react)
        }
    }
    val moving = LocalListMoving.current
    // Where the long press was, for [atPress]: the menu is anchored to a point there (below).
    var pressAt by remember(menu) { mutableStateOf<Offset?>(null) }
    val openLinks = LocalOpenLinks.current
    // Rebuilt with each composition, so a menu left open while a read changes the row copies the text shown now.
    val copy = { if (text != null) { clipboard.setText(AnnotatedString(text)); copied(context) } }
    // Keyed on the menu (its message), so a slot given another message never opens the old one's. [moving] is remembered
    // on the list's state, which lives as long as the chat, so the detector never holds a stale one.
    Box(if (!offered && !atPress) Modifier else Modifier.pointerInput(menu, offered) {
        awaitEachGesture {
            // Opens while the finger is still down, as the iPhone's long press ends, with the system's long-press tick.
            // With nothing offered (file cards only), the hold is still taken, so it opens nothing.
            longPressFirst(moving) { where ->
                if (offered) { pressAt = where; menu.show(); haptics.performHapticFeedback(HapticFeedbackType.LongPress) }
            }
        }
    }) {
        // Each item as TalkBack actions, in the order given (Chat.actionOrder for the message, Chat.cardItems for a card):
        // the reactions with More after them, as the menu's quick row.
        fun actionsOf(order: List<Chat.MenuItem>) = order.flatMap { item ->
            when (item) {
                Chat.MenuItem.REPLY -> listOfNotNull(reply?.let { r -> CustomAccessibilityAction(Chat.replyAction) { r(); true } })
                Chat.MenuItem.REACT -> if (react == null) emptyList() else
                    Chat.reactActions(pills).map { (label, e) -> CustomAccessibilityAction(label) { react(e); true } } +
                        listOfNotNull(moreSheet?.let { CustomAccessibilityAction(ChatEmoji.moreLabel) { openMore(); true } })
                Chat.MenuItem.COPY -> listOf(CustomAccessibilityAction(Chat.copyTextAction) { copy(); true })
            }
        }
        // A table message's links, last (after Copy text), on the element that reads its words (slice H): one action
        // that opens them all in the chat's sheet, however many there are (tablelinks-8046). Given here whatever the
        // menu offers, so the bubble never sets actions of its own over the menu's. Card actions only for file cards
        // ([atPress]); a text row has no cards and drops them (filemenu review NIT).
        val own = actionsOf(if (atPress) Chat.filesWordsOrder(items) else Chat.actionOrder(items))
        content(own + linksAction(links, openLinks) { keyboard?.hide(); focusManager.clearFocus() },
            if (atPress) actionsOf(Chat.cardItems(items)) else emptyList())
        // The menu is a window of its own, so the app's text size reaches it only through AppTextSizeScope.
        if (offered) {
            val shownMenu: @Composable () -> Unit = {
                MessageMenu(menu.shown, menu::close, p) {
                    // The quick reactions (More last among them), Reply, then Copy text, as the iPhone's sheet (Chat.menuItems).
                    for (item in items) when (item) {
                        // A tap on a reaction toggles it and closes the menu.
                        Chat.MenuItem.REACT -> react?.let { r -> QuickReactions(pills, p, onMore = { menu.close(); openMore() }) { e -> menu.close(); r(e) } }
                        Chat.MenuItem.REPLY -> reply?.let { r -> DropdownMenuItem(text = { Text(Chat.replyAction, color = p.primary) }, onClick = { menu.close(); r() }) }
                        Chat.MenuItem.COPY -> DropdownMenuItem(text = { Text(Chat.copyTextAction, color = p.primary) }, onClick = { copy(); menu.close() })
                    }
                }
            }
            val at = pressAt
            // [atPress]: a zero-size anchor at the finger, so the menu opens there and, with no room below, flips to end
            // there (an offset from the whole message would flip it above the message). Absolute, as a press is measured
            // from the left in either layout direction (filemenu reviews 2 and 3).
            if (atPress && at != null) Box(Modifier.align(AbsoluteAlignment.TopLeft)
                .absoluteOffset { IntOffset(at.x.roundToInt(), at.y.roundToInt()) }.size(0.dp)) { shownMenu() }
            else shownMenu()
        }
    }
}

/** A message menu's actions on a bubble's own text element (the bubble keeps each link's entry; nothing is merged);
 *  nothing when there are none. */
private fun Modifier.menuActions(actions: List<CustomAccessibilityAction>): Modifier =
    if (actions.isEmpty()) this else this.semantics { customActions = actions }

/** kosmos#8046 audit item 8: More (the iPhone's sheet at full height): "Reactions" and Done over the board's 80, eight to a
 *  row, the person's own marked; a pick toggles that reaction at once and then closes the sheet, as the iPhone's pick
 *  does (react, then dismiss). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MoreReactions(mine: Set<String>, p: ChatPalette, close: () -> Unit, pick: (String) -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    // The marks as they stand: a pick here toggles its own, so a sheet that settles back open shows what went. A change
    // from elsewhere while it is open (the Mac's answer, a refusal included) is not followed, as the iPhone's sheet holds
    // what it opened on.
    var marked by remember { mutableStateOf(mine) }
    // Done and a pick act at once, then slide the sheet away as a swipe does and close it. Only the first tap acts (a
    // second, or a pick racing Done, would toggle a reaction twice), and the sheet closes once the slide ends, however it
    // ends: a second touch can cut the slide short and settle the sheet back open, and it still closes then (without the
    // rest of its slide), since the pick has already gone.
    var leaving by remember { mutableStateOf(false) }
    val act: (() -> Unit) -> Unit = { now ->
        if (!leaving) {
            leaving = true; now()
            // Also run when the hide is cancelled (the chat leaving mid-slide, or a touch cutting it short): close() then
            // only clears the chat's holder, which is what ends the sheet.
            scope.launch { sheet.hide() }.invokeOnCompletion { close() }
        }
    }
    ModalBottomSheet(onDismissRequest = close, sheetState = sheet, containerColor = p.ground) {
        SheetBarsFollowTheMode()
        // The sheet is a window of its own, so the app's text size reaches it only through AppTextSizeScope.
        AppTextSizeScope {
            // ModalBottomSheet keeps its content clear of the navigation bar itself.
            Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(ChatEmoji.moreTitle, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f).semantics { heading() })
                    // Done only closes, as the iPhone's; in the link colour, the app's colour for a text button (the
                    // iPhone's is its gold).
                    Box(Modifier.sizeIn(minWidth = 64.dp, minHeight = 44.dp).clickable(role = Role.Button) { act {} },
                        contentAlignment = Alignment.Center) {
                        Text(ChatEmoji.done, color = p.link, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                EmojiGrid(p, { e -> act { pick(e); marked = if (e in marked) marked - e else marked + e } }, marked = marked,
                    spoken = { e -> ChatEmoji.reactSpoken(e, e in marked) })
            }
        }
    }
}

/** kosmos#8046 slice C2 part 3: the sheet's row of quick reactions (Chat.quickReactions), each a 44 dp target, the person's
 *  own marked; wrapped onto more lines when they do not fit (large text), never cut. TalkBack hears "React with" or
 *  "Remove your" and a button, as the iPhone's sheet says it, with no selected state (it would add "Not selected" to
 *  the six that are not the person's). The pills under a message differ on purpose: there the words are the emoji and
 *  count, so the person's own is marked selected, where here the words already say it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun QuickReactions(pills: List<Chat.Reaction>, p: ChatPalette, onMore: () -> Unit, onPick: (String) -> Unit) {
    FlowRow(Modifier.padding(horizontal = 6.dp, vertical = 2.dp)) {
        for (e in Chat.quickReactions) {
            val mine = pills.any { it.emoji == e && it.mine }
            Box(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).clip(CircleShape)
                .background(if (mine) p.personBubble else Color.Transparent)
                .clickable(role = Role.Button) { onPick(e) }
                .clearAndSetSemantics { contentDescription = ChatEmoji.reactSpoken(e, mine) },
                contentAlignment = Alignment.Center) { Text(e, fontSize = 22.sp) }
        }
        // More last, as the iPhone's: the board's whole list in a sheet.
        Box(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onMore)
            .clearAndSetSemantics { contentDescription = ChatEmoji.moreLabel },
            contentAlignment = Alignment.Center) { FaceGlyph(p.secondary, plus = true) }
    }
}

/** kosmos#8046 slice C2 part 3: the pills under a message (the iPhone's ReactionPills), each "\uD83D\uDC4D 2" (the count
 *  only past one), the person's own in their bubble colour, with a link-coloured edge where tappable. Tappable (a 44 dp
 *  target, toggling it) only where [toggle] is given; elsewhere plain words, never a button that does nothing. Wrapped
 *  onto more lines, never one wide row. Each pill is its own TalkBack stop, the person's own selected: the iPhone instead
 *  reads the pills inside the bubble's one element (". Reactions: ..."), which Android's bubble, whose text node keeps
 *  its own actions and its links' entries (TalkBack's Links menu), does not have. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ReactionPills(pills: List<Chat.Reaction>, p: ChatPalette, toggle: ((String) -> Unit)?, trailing: Boolean) {
    // As the iPhone's: 6 dp between pills on a line; between wrapped lines, plain pills keep 6 dp and tappable ones touch
    // target to target (the gap is the target's own margin), with 3 dp above and below the pill so lines taller than 44 dp
    // at large text do not touch.
    FlowRow(Modifier.padding(horizontal = 4.dp, vertical = 2.dp),
        horizontalArrangement = if (trailing) Arrangement.spacedBy(6.dp, Alignment.End) else Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(if (toggle == null) 6.dp else 0.dp)) {
        for (pill in pills) key(pill.emoji) {
            val face = Modifier.clip(RoundedCornerShape(50)).background(if (pill.mine) p.personBubble else p.card)
                .then(if (toggle != null) Modifier.border(if (pill.mine) 1.dp else 0.5.dp, if (pill.mine) p.link else p.separator, RoundedCornerShape(50)) else Modifier)
                .padding(horizontal = 8.dp, vertical = 4.dp)
            val said = Chat.pillSpoken(pill)
            if (toggle == null) Text(Chat.pillShown(pill), color = p.primary, fontSize = 13.sp,
                modifier = face.clearAndSetSemantics { contentDescription = said })
            else Box(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).clip(RoundedCornerShape(50))
                .clickable(role = Role.Button) { toggle(pill.emoji) }
                // clickable gives the role and the click; the words are the pill's own, said once, and the person's own is
                // selected (the iPhone's isSelected trait), the others say no state at all, never "Not selected".
                .clearAndSetSemantics { contentDescription = said; if (pill.mine) selected = true },
                contentAlignment = Alignment.Center) {
                Text(Chat.pillShown(pill), color = p.primary, fontSize = 13.sp, modifier = Modifier.padding(vertical = 3.dp).then(face))
            }
        }
    }
}

/** Which message's menu is up in this chat, by key: one at a time (a second long press, even with another finger,
 *  takes it over). A menu whose message leaves the screen goes with it and is not brought back when it returns; so does
 *  one on a phone-sent message when the next read turns it into the Mac's kept one. This differs from the iPhone, whose
 *  one sheet holds what it was opened on so a replaced row cannot take it away; Copy text here copies the text shown. */
private val LocalOpenMenu = compositionLocalOf<MutableState<Any?>?> { null }

/** What More's sheet was opened on: the reactions already the person's (marked) and how to toggle one on that message. */
private class MoreTarget(val mine: Set<String>, val react: (String) -> Unit)

/** The chat's one More sheet (kosmos#8046 audit item 8); unlike a message's menu, it stays when its message leaves the
 *  screen, as the iPhone's sheet does. */
private val LocalOpenMore = compositionLocalOf<MutableState<MoreTarget?>?> { null }

/** tablelinks-8046: the chat's one sheet of a table message's links; unlike a message's menu, it stays when its message
 *  leaves the screen, as More's sheet does. */
private val LocalOpenLinks = compositionLocalOf<MutableState<List<String>?>?> { null }

/** The one TalkBack action that opens a table message's [links] in the chat's sheet ([TableLinks]), after [before] (the
 *  keyboard put down); none for a message with no links, or outside
 *  ChatScreen, which holds the sheet (over a loaded conversation and the bubbles sent before one has loaded). One action however many links there are:
 *  an action each passed Android's limit of custom actions on one element (ChatMarkdown.maxCustomActions) at about
 *  thirty, and the links past it could not be reached with TalkBack at all. */
private fun linksAction(links: List<String>, open: MutableState<List<String>?>?, before: () -> Unit): List<CustomAccessibilityAction> =
    if (links.isEmpty() || open == null) emptyList()
    else listOf(CustomAccessibilityAction(ChatMarkdown.linksAction) { before(); open.value = links; true })

/**
 * kosmos#11678: a sheet's window sets its bars' icons for the mode it was made in, and a light/dark switch is handled
 * in place, so an open sheet sets them again here from the mode now. Seen on Android 14 and 15 without it (the plan
 * for kosmos#11678 has the measurement): dark icons on the dark bar after a switch to dark, white on the light one
 * after a switch to light. ChatSheetBarsTest holds it.
 */
@Composable
internal fun SheetBarsFollowTheMode() {
    val view = LocalView.current
    val dark = isSystemInDarkTheme()
    SideEffect {
        var at: android.view.ViewParent? = view as? android.view.ViewParent ?: view.parent
        while (at != null && at !is DialogWindowProvider) at = at.parent
        val window = (at as? DialogWindowProvider)?.window ?: return@SideEffect
        WindowCompat.getInsetsController(window, window.decorView).apply {
            isAppearanceLightStatusBars = !dark
            isAppearanceLightNavigationBars = !dark
        }
    }
}

/** tablelinks-8046: a table message's links, each its own TalkBack stop ("Open link 3 to x.example", a button), under a
 *  "Links" heading and Done, as More's sheet is laid out. A tap opens the link and closes the sheet; Done only closes. A
 *  sheet, not more actions on the bubble, so a table of any size has every link in reach. Internal for the fixture. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun TableLinks(urls: List<String>, p: ChatPalette, close: () -> Unit) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val uris = LocalUriHandler.current
    val labels = remember(urls) { ChatMarkdown.linkActionLabels(urls) }
    // Only the first tap acts, as More's sheet: a second one would open a second link while the first slides away.
    var leaving by remember { mutableStateOf(false) }
    val act: (() -> Unit) -> Unit = { now ->
        if (!leaving) {
            leaving = true; now()
            scope.launch { sheet.hide() }.invokeOnCompletion { close() }
        }
    }
    ModalBottomSheet(onDismissRequest = close, sheetState = sheet, containerColor = p.ground) {
        SheetBarsFollowTheMode()
        // The sheet is a window of its own, so the app's text size reaches it only through AppTextSizeScope.
        AppTextSizeScope {
            Column(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(ChatMarkdown.linksTitle, color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f).semantics { heading() })
                    Box(Modifier.sizeIn(minWidth = 64.dp, minHeight = 44.dp).clickable(role = Role.Button) { act {} },
                        contentAlignment = Alignment.Center) {
                        Text(ChatEmoji.done, color = p.link, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
                LazyColumn(Modifier.fillMaxWidth()) {
                    // Keyed by place, not address: a message can link the same address twice.
                    items(urls.size) { i ->
                        val url = urls[i]
                        Column(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                            .clickable(role = Role.Button) { act { try { uris.openUri(url) } catch (e: Exception) { } } }
                            // Its words are the action's, as the bubble's link actions were named; the address is shown.
                            // After clickable, so the click survives the clearing; the role set again since it is cleared.
                            .clearAndSetSemantics { contentDescription = labels[i]; role = Role.Button }
                            .padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.Center) {
                            Text(ChatMarkdown.linkHost(url), color = p.link, fontSize = 16.sp)
                            Text(url, color = p.secondary, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        }
    }
}

/** Whether the chat's list is moving (a fling, a drag): a press that lands on a moving list is the reader catching it. */
private val LocalListMoving = compositionLocalOf<() -> Boolean> { { false } }

private class MessageMenuState(private val key: Any, private val open: MutableState<Any?>) {
    // Only the rows whose answer changes compose again when a menu opens or closes.
    private val isShown = derivedStateOf { open.value == key }
    val shown: Boolean get() = isShown.value
    fun show() { open.value = key }
    fun close() { if (open.value == key) open.value = null }
}

@Composable
private fun rememberMenu(key: Any): MessageMenuState {
    val open = LocalOpenMenu.current ?: remember { mutableStateOf<Any?>(null) }
    val menu = remember(key, open) { MessageMenuState(key, open) }
    DisposableEffect(menu) { onDispose { menu.close() } }
    return menu
}

/** Copied: on Android 12 and earlier nothing says so (13 and later show the clipboard's own preview), so a short note
 *  does, and TalkBack reads it. */
private fun copied(context: android.content.Context) {
    if (android.os.Build.VERSION.SDK_INT < 33) android.widget.Toast.makeText(context, Chat.copiedLine, android.widget.Toast.LENGTH_SHORT).show()
}

/** A message's menu in the chat's own colours (the chat sets no Material theme, so a menu left to it is light in dark
 *  mode too), set off from the bubbles under it by the choice buttons' fill and edge. */
@Composable
private fun MessageMenu(expanded: Boolean, close: () -> Unit, p: ChatPalette, items: @Composable () -> Unit) {
    DropdownMenu(expanded = expanded, onDismissRequest = close, containerColor = p.card,
        border = androidx.compose.foundation.BorderStroke(1.dp, p.optionStroke)) {
        AppTextSizeScope { items() }
    }
}

/** A long press, seen before the bubble's own links (the Initial pass, as the iPhone's highPriorityGesture): [onLong] runs
 *  once the first finger has stayed down, within the touch slop, for the long-press time, while it is still down. Then
 *  the rest of the press is taken until every finger is up, so the link under it does not open as well. A tap or a drag
 *  (a scroll) is left alone: the list starts a scroll only past the touch slop, where this gives up, and a press that
 *  lands while the list is still moving ([moving], a finger catching a fling) is left to the list. Before the hold time
 *  only the first finger counts: the first one lifting is a tap. The down itself is left to the link, whose tap the
 *  taken rest of the press then cancels. */
private suspend fun androidx.compose.ui.input.pointer.AwaitPointerEventScope.longPressFirst(
    moving: () -> Boolean, onLong: (at: Offset) -> Unit,
) {
    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
    if (moving()) return
    var ended = false
    withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
        while (true) {
            val c = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
            if (c == null || !c.pressed || c.isConsumed || (c.position - down.position).getDistance() > viewConfiguration.touchSlop) {
                ended = true; break
            }
        }
    }
    if (ended) return
    onLong(down.position)
    // Held: take the rest of the press, up included, before the link or the list see it.
    while (true) {
        val e = awaitPointerEvent(PointerEventPass.Initial)
        e.changes.forEach { it.consume() }
        if (e.changes.none { it.pressed }) break
    }
}

@Composable
private fun FailedLineView(line: Chat.FailedLine, p: ChatPalette, onRetry: () -> Unit) {
    // One element for TalkBack (its words, the Mac's reason, and Try again as its one action), as the iPhone's
    // FailedLineView; the line is in the secondary colour, as there (only a phone-sent bubble's line is red).
    val spoken = line.text + " " + line.because
    if (line.canRetry) {
        Row(
            Modifier.padding(start = 6.dp, end = 6.dp).minimumInteractiveComponentSize()
                .clickable(role = Role.Button, onClickLabel = Chat.tryAgainAction, onClick = onRetry)
                .clearAndSetSemantics { contentDescription = spoken; role = Role.Button },
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(Chat.failedWords + ", ", color = p.secondary, fontSize = 12.sp)
            Text(line.button ?: "", color = p.link, fontSize = 12.sp, fontWeight = FontWeight.Medium)
            Text(".", color = p.secondary, fontSize = 12.sp)
        }
    } else Text(line.text, color = p.secondary, fontSize = 12.sp,
        modifier = Modifier.padding(top = 2.dp, start = 6.dp, end = 6.dp).clearAndSetSemantics { contentDescription = spoken })
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun SentRow(
    pending: Chat.Pending, name: String, p: ChatPalette, time: (Long) -> String, maxWidth: androidx.compose.ui.unit.Dp,
    agentRunning: Boolean, retrying: Boolean, onRetry: (String) -> Unit, onDelete: (String) -> Unit,
    /** kosmos#8046 slice C2: what it answers, drawn as its kept row will draw it, and Send as a new message for a reply
     *  the Mac refused because its original is gone. */
    head: Chat.ReplyHead? = null, headHidden: Boolean = false, onSendAsNew: (String) -> Unit = {},
) {
    val menu = rememberMenu("pending|" + pending.id)
    // TalkBack reads it as its kept row will be read (kosmos#8046): "You", the time once it shows as sent, then the
    // words (a table by its rows). The Box below is its one element, with its own click labels.
    val spoken = remember(pending.text, pending.shownAsSent, pending.at, time) { Chat.pendingSpoken(pending, time) }
    // A table message still sending: the Box carries that label itself and offers the table's links, as one action that
    // opens them in the chat's sheet (slice H, tablelinks-8046; the bubble inside says nothing).
    val isTable = remember(pending.text) { ChatMarkdown.blocks(pending.text).any { it is ChatMarkdown.Block.TableBlock } }
    val openLinks = LocalOpenLinks.current
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    // The keyboard put down first, as CopyMenu and More do.
    val tableLinks = remember(pending.text, openLinks, keyboard, focusManager) {
        linksAction(ChatMarkdown.tableMessageLinks(pending.text), openLinks) { keyboard?.hide(); focusManager.clearFocus() }
    }
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current
    Column(Modifier.fillMaxWidth().padding(start = 12.dp, end = 12.dp, top = 8.dp), horizontalAlignment = Alignment.End) {
        head?.let { ReplyHeadLine(it, hidden = headHidden, p, maxWidth) }
        Box(Modifier.alpha(if (pending.shownAsSent) 1f else 0.6f).combinedClickable(
            // A button only when tapping does something; otherwise only the long press (Copy, Delete) is offered.
            role = if (pending.failed && agentRunning) Role.Button else null,
            onClickLabel = if (pending.failed && agentRunning) Chat.tryAgainAction else null,
            onLongClickLabel = Chat.moreAction,
            onClick = { if (pending.failed && agentRunning && !retrying) onRetry(pending.id) },
            onLongClick = { menu.show() },
        ).then(if (!isTable) Modifier else Modifier.semantics {
            contentDescription = spoken; if (tableLinks.isNotEmpty()) customActions = tableLinks })) {
            // A plain message: its bubble's label is merged into the Box. A table (slice H): the Box says it, above, and
            // the bubble says nothing, since Compose would leave merged-up words on a child and links where nothing
            // focuses them.
            if (isTable) Bubble(pending.text, mine = true, p = p, maxWidth = maxWidth, lastOfRun = true, stop = false)
            else Bubble(pending.text, mine = true, p = p, maxWidth = maxWidth, lastOfRun = true,
                actions = Modifier.semantics { contentDescription = spoken })
            // The menu is a window of its own, so the app's text size reaches it only through AppTextSizeScope.
            MessageMenu(menu.shown, menu::close, p) {
                DropdownMenuItem(text = { Text(Chat.copyAction, color = p.primary) }, onClick = { clipboard.setText(AnnotatedString(pending.text)); copied(context); menu.close() })
                // Red, as the iPhone's Delete (role: .destructive).
                if (pending.deletable) DropdownMenuItem(text = { Text(Chat.deleteAction, color = p.danger) }, onClick = { onDelete(pending.id); menu.close() })
            }
        }
        val small = Modifier.padding(top = 3.dp, start = 6.dp, end = 6.dp)
        when (val s = pending.state) {
            // Keeps the line's height while sending, unseen and unread (no time is said for a message not yet sent).
            Chat.PendingState.Sending -> Text(time(pending.at), color = Color.Transparent, fontSize = 11.sp, modifier = small.clearAndSetSemantics { })
            // Its time is in the bubble's label, so the line is not read again.
            is Chat.PendingState.Kept, Chat.PendingState.Taken ->
                Text(time(pending.at), color = p.secondary, fontSize = 11.sp, modifier = small.clearAndSetSemantics { })
            is Chat.PendingState.KeptUndelivered -> Text(s.note, color = p.secondary, fontSize = 12.sp, modifier = small)
            Chat.PendingState.Unconfirmed -> Text("Not confirmed", color = p.secondary, fontSize = 12.sp, modifier = small)
            is Chat.PendingState.Failed -> {
                val (line, canRetry) = Chat.notSentLine(agentRunning, name)
                // The line that says "Tap to try again" is itself the button, as the iPhone's NotSentLine.
                Text("! " + if (retrying) "sending…" else line, color = p.danger, fontSize = 12.sp,
                    // Read without the "!" glyph, as the failed line is.
                    modifier = small.semantics { contentDescription = if (retrying) "sending…" else line }.minimumInteractiveComponentSize().then(
                        if (canRetry && !retrying) Modifier.clickable(role = Role.Button, onClickLabel = Chat.tryAgainAction) { onRetry(pending.id) }
                        else Modifier))
                // The board's "Press x" (its reply strip) becomes this bubble's own button where it has one.
                val asNew = pending.replyTo != null && Chat.replyRefusedForGood(s.reason)
                s.reason?.let { Text(Chat.sentence(if (asNew) Chat.withoutStripInstruction(it) else it), color = p.secondary, fontSize = 11.sp,
                    modifier = Modifier.padding(start = 6.dp, end = 6.dp)) }
                if (asNew && canRetry && !retrying) Text(Chat.sendAsNewAction, color = p.link, fontSize = 12.sp, fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.minimumInteractiveComponentSize()
                        .clickable(role = Role.Button) { onSendAsNew(pending.id) }.padding(horizontal = 6.dp))
            }
        }
    }
}

@Composable
private fun Bubble(text: String, mine: Boolean, p: ChatPalette, maxWidth: androidx.compose.ui.unit.Dp, lastOfRun: Boolean,
                   actions: Modifier = Modifier, spoken: String? = null,
                   /** Whether a table bubble is a TalkBack stop of its own (merging its pieces, labelled). False inside a
                    *  parent that is the stop and carries the message's label and links itself (a message still sending,
                    *  whose clickable Box does): the bubble then says nothing, or TalkBack would find its words on a child
                    *  (Compose reports the unmerged tree) and its links where nothing can focus them. */
                   stop: Boolean = true) {
    val shape = RoundedCornerShape(
        topStart = 18.dp, topEnd = 18.dp,
        bottomStart = if (!mine && lastOfRun) 4.dp else 18.dp,
        bottomEnd = if (mine && lastOfRun) 4.dp else 18.dp,
    )
    // Opening a link never crashes the app: a phone with no browser for it just does nothing.
    val uris = LocalUriHandler.current
    val open = remember(uris) { { url: String -> try { uris.openUri(url) } catch (e: Exception) { } } }
    val frame = Modifier.widthIn(max = maxWidth).clip(shape).background(if (mine) p.personBubble else p.agentBubble)
        .padding(horizontal = ChatMarkdown.bubbleInset.dp, vertical = 10.dp).then(actions)
    // kosmos#8046 slice H: a message with a Markdown table is its pieces in order, each table drawn as a table (the
    // iPhone's MessageBody); any other message is the one Text it always was.
    val blocks = remember(text) { ChatMarkdown.blocks(text) }
    val only = blocks.singleOrNull() as? ChatMarkdown.Block.Text
    if (only != null) {
        Text(messageText(text, p, open), color = p.primary, fontSize = 16.sp, lineHeight = 21.sp,
            modifier = if (spoken != null) frame.semantics { contentDescription = spoken } else frame)
        return
    }
    val cellText = remember(p, open) { { s: String -> messageText(s, p, open) } }
    // Read only when the caller gives no label (ChatMarkdown keeps it by text, as the iPhone).
    val said = remember(text, spoken) { spoken ?: ChatMarkdown.messageSpoken(text) }
    // One TalkBack item, as the iPhone's bubble: the bubble's node says the message with each table read as its rows (the
    // caller's label when it gives one, Chat.bubbleSpoken's who and when), never pipe by pipe, and keeps its actions. The
    // pieces are cleared on a node of their own inside it, so the bubble's node carries one label and its actions
    // untouched. Its links are the caller's actions (CopyMenu's links), since the pieces' link stops are cleared.
    // Merging makes it a TalkBack stop in its own right, not by TalkBack's fallback for a labelled node with a child;
    // with [stop] false it is cleared, and the parent that is the stop says it.
    Column(if (stop) frame.semantics(mergeDescendants = true) { contentDescription = said } else frame.clearAndSetSemantics { }) {
        Column(Modifier.clearAndSetSemantics { }, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (b in blocks) when (b) {
                is ChatMarkdown.Block.Text -> Text(messageText(b.text, p, open), color = p.primary, fontSize = 16.sp, lineHeight = 21.sp)
                is ChatMarkdown.Block.TableBlock -> MessageTable(b.table, p, budget = ChatMarkdown.budget(maxWidth.value.toDouble()).dp, cellText = cellText)
            }
        }
    }
}

/** A message's text as the bubble draws it: Chat.spans, links tappable (web pages only). */
private fun messageText(text: String, p: ChatPalette, open: (String) -> Unit): AnnotatedString = buildAnnotatedString {
    for (s in Chat.spans(text)) when (s) {
        is Chat.Span.Link -> withLink(LinkAnnotation.Url(s.url, TextLinkStyles(SpanStyle(color = p.link, textDecoration = TextDecoration.Underline)),
            linkInteractionListener = { open(s.url) })) { append(s.text) }
        is Chat.Span.Text -> withStyle(SpanStyle(
            fontWeight = if (s.bold) FontWeight.SemiBold else null,
            fontFamily = if (s.code) FontFamily.Monospace else null,
            textDecoration = if (s.strike) TextDecoration.LineThrough else null,
            fontStyle = if (s.italic) FontStyle.Italic else null,
        )) { append(s.text) }
    }
}

@Composable
private fun Composer(
    name: String, draft: String, p: ChatPalette, note: String?, onDraft: (String) -> Unit, onSend: () -> Unit, noteDanger: Boolean = false,
    /** kosmos#8046 slice C2: "Replying to Dana: ..." while the next send answers a message, with its x. */
    replying: String? = null, onStopReplying: () -> Unit = {}, field: FocusRequester = remember { FocusRequester() },
    /** kosmos#8046 audit item 8: the emoji panel open, in the keyboard's place (the caller keeps it). */
    emojiOpen: Boolean = false, onEmojiOpen: (Boolean) -> Unit = {},
    /** The box's words now, not as this composition drew them: two picks in one frame are two picks (the iPhone's
     *  kosmos#7268 review 3). */
    currentDraft: () -> String = { draft },
    mic: DictationTap? = null,
) {
    // The box's words with their cursor, so an emoji goes in at the cursor (ChatEmoji.insert, the board's pjEmojiInsert).
    // The words themselves are the caller's [draft]: when it changes from outside (a send empties it, a restore), the
    // cursor goes to its end. That needs the draft to come back exactly as given (ChatHost keeps the string as it is): a
    // store that trimmed or lagged would put the cursor at the end on every key.
    var typed by remember { mutableStateOf(TextFieldValue(draft, TextRange(draft.length))) }
    val value = if (typed.text == draft) typed else TextFieldValue(draft, TextRange(draft.length))
    val keyboard = LocalSoftwareKeyboardController.current
    val focusManager = LocalFocusManager.current
    // The face opens the panel and lets the keyboard go; the keyboard symbol closes it and brings the keyboard back
    // (ChatView's ComposerEmojiButton action). Asked a frame later, once the panel has gone from the layout.
    var typeAsk by remember { mutableIntStateOf(0) }
    // The selection as it was when the panel opened: the box losing focus collapses it to a cursor (foundation 1.7.3's
    // deselect), but a pick replaces it, as on the iPhone and the board. After a pick it is the cursor after the glyph.
    // Not kept through a recreation (a text-size change), nor is the box's cursor (both go to the end of the
    // words), as before this change.
    var kept by remember { mutableStateOf<TextRange?>(null) }
    // However the panel closes (the keyboard symbol, a tap in the box, Back, a new opening), the kept place goes with it.
    LaunchedEffect(emojiOpen) { if (!emojiOpen) kept = null }
    // Words changed from outside (a send, a restore) take over the box with the cursor at their end, and the kept place
    // goes, so a later return of the old words never brings back an old place in them.
    // Compared with the words now, not this composition's draft: a key or a pick landing before the effect runs is the
    // box's own and keeps its place.
    LaunchedEffect(draft) { val now = currentDraft(); if (typed.text != now) { typed = TextFieldValue(now, TextRange(now.length)); kept = null } }
    // While the panel is open the box is unfocused (opening clears focus; a tap in the box closes the panel), so nothing
    // but a pick moves the place, and kept, the cursor after the last pick, cannot go stale against the box's own.
    LaunchedEffect(typeAsk) { if (typeAsk > 0) { withFrameNanos { }; runCatching { field.requestFocus() }; keyboard?.show() } }
    // The navigation bar's room is under the box, or under the panel while it is open (which carries it in its colour).
    // Sideways (a 3-button bar in landscape) the box always keeps clear of it.
    Column(Modifier.fillMaxWidth().background(p.ground).then(
        if (emojiOpen) Modifier.windowInsetsPadding(WindowInsets.navigationBars.only(WindowInsetsSides.Horizontal))
        else Modifier.navigationBarsPadding())) {
        note?.let { Text(it, color = if (noteDanger) p.danger else p.secondary, fontSize = 13.sp,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
        // Its own line, so no other line can hide where the words are going.
        if (mic?.dictation?.onDefaultService == true) Text(ChatDictation.defaultServiceLine, color = p.secondary, fontSize = 13.sp,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp))
        replying?.let { ReplyStrip(it, p, onStopReplying) }
        Row(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 8.dp), verticalAlignment = Alignment.Bottom) {
            Row(Modifier.weight(1f).clip(RoundedCornerShape(20.dp)).background(p.field).padding(start = 14.dp, end = 2.dp),
                verticalAlignment = Alignment.Bottom) {
                // At least the face's 44 dp, the one line centred in it (taller text grows the box as before).
                Box(Modifier.weight(1f).heightIn(min = 44.dp).padding(vertical = 10.dp), contentAlignment = Alignment.CenterStart) {
                    if (draft.isEmpty()) Text(Chat.placeholder(name), color = p.secondary, fontSize = 16.sp)
                    BasicTextField(
                        value = value, onValueChange = { v -> typed = v; if (v.text != currentDraft()) onDraft(v.text) }, minLines = 1, maxLines = 6,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(
                            capitalization = androidx.compose.ui.text.input.KeyboardCapitalization.Sentences),
                        textStyle = TextStyle(color = p.primary, fontSize = 16.sp),
                        cursorBrush = SolidColor(p.link),
                        modifier = Modifier.fillMaxWidth().heightIn(min = 21.dp).focusRequester(field)
                            // Typing in the box closes the panel (ChatView: composerFocused closes emojiOpen).
                            .onFocusChanged { if (it.isFocused && emojiOpen) onEmojiOpen(false) }
                            // Named only while empty, so TalkBack reads the typed words, not the placeholder, once there are some.
                            .then(if (draft.isEmpty()) Modifier.semantics { contentDescription = Chat.placeholder(name) } else Modifier)
                            // As the board's aria-describedby: the reply is heard whenever the box is reached, not only when chosen.
                            .then(if (replying != null) Modifier.semantics { stateDescription = replying } else Modifier),
                    )
                }
                EmojiButton(emojiOpen, p) {
                    if (emojiOpen) { onEmojiOpen(false); typeAsk++ }
                    else {
                        kept = if (typed.text == currentDraft()) typed.selection else null
                        keyboard?.hide(); focusManager.clearFocus(); onEmojiOpen(true)
                    }
                }
            }
            // The arrow shows only when there is something to send (ComposerLogic); Return makes a new line. Otherwise,
            // and always while dictating, the microphone is in its place (ComposerExtras.showsSend).
            if (ChatDictation.showsSend(Chat.sameWords(draft), 0, dictating = mic?.dictation?.busy == true)) {
                Spacer(Modifier.size(8.dp))
                Box(Modifier.size(40.dp).clip(CircleShape).background(p.send).clickable(role = Role.Button, onClickLabel = "Send", onClick = onSend)
                    .semantics { contentDescription = "Send" }, contentAlignment = Alignment.Center) {
                    Text("↑", color = p.ground, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                }
            } else if (mic != null) {
                Spacer(Modifier.size(8.dp))
                MicButton(mic, rest = p.secondary, stop = p.danger)
            }
        }
        // In the keyboard's place while open: the keyboard has gone, so the panel sits where it was.
        if (emojiOpen) EmojiPanel(p, pick = { g ->
            val now = currentDraft()
            val (a, b) = ChatEmoji.pickAt(now, typed.text, typed.selection.start, typed.selection.end, kept?.let { Pair(it.start, it.end) })
            val (t, c) = ChatEmoji.insert(g, now, a, b)
            typed = TextFieldValue(t, TextRange(c)); kept = TextRange(c)
            onDraft(t)
        })
    }
}

/**
 * kosmos#8046 slice C2: the strip above the box (ChatView.replyStrip): who and what the next send answers, after a bar on
 * the leading edge, and an x that stops replying. TalkBack hears it when Reply is chosen (the screen announces it, as
 * the iPhone does, for a first Reply and a change to another message alike), and from the box's state.
 */
@Composable
private fun ReplyStrip(line: String, p: ChatPalette, onStop: () -> Unit) {
    val bar = p.separator
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 4.dp, top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(line, color = p.secondary, fontSize = 13.sp, lineHeight = 17.sp, maxLines = 2,
            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f)
                .drawBehind {
                    val w = 2.dp.toPx()
                    val x = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Rtl) size.width - w else 0f
                    drawRect(bar, topLeft = androidx.compose.ui.geometry.Offset(x, 0f), size = androidx.compose.ui.geometry.Size(w, size.height))
                }
                .padding(start = 10.dp))
        Box(Modifier.sizeIn(minWidth = 44.dp, minHeight = 44.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onStop)
            .clearAndSetSemantics { contentDescription = Chat.stopReplyingAction; role = Role.Button }, contentAlignment = Alignment.Center) {
            Text("\u00D7", color = p.secondary, fontSize = 22.sp)
        }
    }
}

/**
 * While the chat is drawn, the window keeps the header on screen with the keyboard up (kosmos#8046, measured through
 * ChatFixtureActivity on a read-only emulator, API 34 and 35; shots in android/evidence/chat-8046):
 * - Android 15 and later (measured on 15): the app is drawn edge to edge (targetSdk 36; the app's themes set no opt-
 *   out), so the chat's imePadding lifts the box and the window does nothing. Without it, inside the app's tabs (a
 *   Column with a weighted Box, MainActivity's BoardHost, on the wiring branch) Android also slides the window up,
 *   so the keyboard is counted twice and the header leaves the screen. The version stands in for "drawn edge to
 *   edge": if the app ever opts in earlier (enableEdgeToEdge below 15), measure those versions again, since the
 *   window's handling of the keyboard there changes with it.
 * - Android 14 and earlier: the window fits the system bars and imePadding reads nothing, so the hold sets resize,
 *   which MainActivity also declares (adjustResize), and the header stays on screen. Only a window that declares no
 *   mode, such as the debug fixture without --ez resize, panned, header off the top, full screen too (measured on 14;
 *   13 and earlier not measured).
 * When the last chat leaves the hold is cleared: a set original comes back at once, and an unspecified one is decided
 * again by Android at the next view visibility change.
 */
@Composable
private fun KeyboardLeftToTheChat() {
    // Which hold, by Android version: see the KDoc above.
    @Suppress("DEPRECATION")
    val hold = if (android.os.Build.VERSION.SDK_INT >= 35) WindowManager.LayoutParams.SOFT_INPUT_ADJUST_NOTHING
        else WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
    val window = LocalContext.current.findActivity()?.window ?: return
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(window, lifecycle) {
        val held = KeyboardHolds.forWindow(window)   // its bookkeeping, unit-tested: KeyboardHold
        held.enter(window.attributes.softInputMode)
        // Posted: set while the frame is being drawn, the change stays on this side and never reaches the window
        // manager (measured: dumpsys still read adjust=pan).
        val set = Runnable { if (held.held) window.setAdjust(hold) }
        window.decorView.post(set)
        // Set again each time the app comes back to the front, since Android may decide the mode afresh when its views
        // are shown again. An observer added to a resumed lifecycle also hears ON_RESUME straight away.
        // Measured on Android 15: still nothing after Home and back.
        val again = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) { window.decorView.removeCallbacks(set); window.decorView.post(set) }
        }
        lifecycle.addObserver(again)
        onDispose {
            lifecycle.removeObserver(again)
            held.leave()
            window.decorView.removeCallbacks(set)
            // Posted for the same reason, and only once no chat holds it; the window's own handling then
            // comes back at the next view visibility change (below). When the activity is going away (a
            // recreation, a finish) it may never run: that window is gone with its mode.
            window.decorView.post {
                val original = held.restoreDue()
                if (original != null) {
                    // Through the attributes: setSoftInputMode drops an unspecified mode on this
                    // side. For an unspecified original this only clears the hold: Android keeps
                    // the hold's adjust (nothing from 15, resize below, reasoned there) until the
                    // next view visibility change (the board WebView's, between the list and a
                    // board page) decides afresh, as before the chat (measured with the wiring:
                    // nothing after Back onto the list, resize once a scroll container shows). A
                    // copy, so the change does not rest on the window's own params object being
                    // compared with itself.
                    window.attributes = WindowManager.LayoutParams().apply {
                        copyFrom(window.attributes)
                        softInputMode = KeyboardHold.withAdjust(softInputMode, original)
                    }
                }
            }
        }
    }
}

/**
 * Changes only the adjust part of the window's mode, so the keyboard is never shown or hidden by a restore. Set every
 * time, even when the attributes already read it: after Home and back Android decides the mode afresh on its own side,
 * which the attributes do not show (measured on Android 15: skipping a set that "matched" left the window on pan).
 */
private fun android.view.Window.setAdjust(adjust: Int) =
    setSoftInputMode(KeyboardHold.withAdjust(attributes.softInputMode, adjust))

/**
 * To the very end of item [last], measured, so a last bubble taller than the screen shows its end. False when the
 * scroll was taken over by another (the person's drag, or another follow); a cancelled caller still ends.
 */
private suspend fun androidx.compose.foundation.lazy.LazyListState.toTheEnd(last: Int): Boolean {
    if (last < 0) return true
    try {
        scrollToItem(last)
        val info = layoutInfo
        val over = info.visibleItemsInfo.lastOrNull()?.let { it.offset + it.size - (info.viewportEndOffset - info.afterContentPadding) } ?: 0
        if (over > 0) scrollBy(over.toFloat())
    } catch (e: kotlinx.coroutines.CancellationException) {
        if (!kotlin.coroutines.coroutineContext.isActive) throw e
        return false
    }
    return true
}

/** Per window, the keyboard hold's bookkeeping (main thread only). */
private object KeyboardHolds {
    private val byWindow = java.util.WeakHashMap<android.view.Window, KeyboardHold>()
    fun forWindow(window: android.view.Window): KeyboardHold = byWindow.getOrPut(window) { KeyboardHold() }
}

internal tailrec fun android.content.Context.findActivity(): android.app.Activity? = when (this) {
    is android.app.Activity -> this
    is android.content.ContextWrapper -> baseContext.findActivity()
    else -> null
}
