package io.kosmos.app.agents

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import io.kosmos.app.board.Agents
import io.kosmos.app.chat.drawBell
import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.sweep.SweepDots

/**
 * kosmos#8046 slice 2: the native Agents tab, ported from ios/Kosmos/AgentsView.swift (Mona Lisa's slice 1 spec,
 * kosmos#6838, and the pills and bubbles of kosmos#7342): one list of agents with picture, presence dot, name, role and
 * status pill, the board's light and dark colours, rows that hold still during live updates (Agents.keepingOrder), and
 * the states for reaching, no agents and not updating. Every decision is in Agents (AgentsLogic.kt, unit-tested); this
 * file only draws. Drawn on an Android 15 emulator over fixed rows by the debug AgentsFixtureActivity (kosmos#10105);
 * not yet seen against a live Mac's list.
 *
 * Not drawn here, as on the iPhone (each a later slice): the + to add an agent and the empty state's "Make an agent"
 * button (TODO kosmos#8046 slice 2b), the sort menu and stars, the memory ring round the picture,
 * the Mac switcher, pull to refresh, and the native chat (a tap opens the board's chat instead).
 */
@Composable
fun AgentsScreen(
    feed: Agents.Feed,
    /** Each agent's picture, decoded off the main thread at the row's size, by session. */
    images: Map<String, ImageBitmap>,
    onOpen: (Agents.Agent) -> Unit,
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    /** The notification ask's two answers, when the host offers it (PushLogic.offersAsk); null draws no ask. */
    notifyAsk: NotifyAsk? = null,
    /** The list's scroll place; the host keeps it so a chat opened and closed over the list returns to the same place. */
    listState: LazyListState = rememberLazyListState(),
    /** kosmos#11485: the agents whose notifications show as muted (Agents.isMuted), and the last failed save's words. */
    muted: Set<String> = emptySet(),
    muteNote: String? = null,
    onDismissMuteNote: () -> Unit = {},
) {
    val p = agentsPalette()
    Box(modifier = modifier.fillMaxSize().background(p.ground)) {
        when (feed.screen) {
            Agents.Screen.REACHING -> Reaching(p)
            Agents.Screen.NO_AGENTS -> NoAgents(p)
            Agents.Screen.UNREACHABLE -> Unreachable(p, onRetry)
            Agents.Screen.LIST -> AgentList(feed, images, p, onOpen, notifyAsk, listState, muted, muteNote, onDismissMuteNote)
        }
    }
}

/** The board's own light and dark tokens (web/index.html), as AgentsView.swift's Palette lists them. */
class AgentsPalette(
    val ground: Color, val card: Color, val primary: Color, val secondary: Color, val separator: Color,
    val avatarFill: Color, val avatarLetter: Color, val banner: Color, val on: Color, val quiet: Color, val dark: Boolean,
) {
    fun pillGround(pill: Agents.Pill): Color = when (pill) {
        Agents.Pill.WORKING -> pair(0xe3f1e8, 0x173a26)
        Agents.Pill.ASKS -> pair(0xe6eefb, 0x1b2c4a)
        Agents.Pill.HELD -> pair(0xfbefd9, 0x3d2e0f)
        Agents.Pill.PROBLEM -> pair(0xfbe3e1, 0x4a1c19)
        Agents.Pill.CANT_TELL -> pair(0xececee, 0x2c2c2e)
    }

    fun pillWord(pill: Agents.Pill): Color = when (pill) {
        Agents.Pill.WORKING -> pair(0x2b7149, 0x6fd69a)
        Agents.Pill.ASKS -> pair(0x2d5fb3, 0x8fb4ff)
        Agents.Pill.HELD -> pair(0x8a5a00, 0xf2c260)
        Agents.Pill.PROBLEM -> pair(0xb3261e, 0xff8a80)
        Agents.Pill.CANT_TELL -> pair(0x5f5f66, 0xa1a1a8)
    }

    fun presence(pr: Agents.Presence): Color = if (pr == Agents.Presence.ON) on else quiet

    private fun pair(light: Long, darkHex: Long) = pick(dark, light, darkHex)
}

/** The light or the dark of a token pair, as an opaque colour. */
private fun pick(dark: Boolean, light: Long, darkHex: Long) = Color(0xff000000 or (if (dark) darkHex else light))

@Composable
fun agentsPalette(): AgentsPalette = agentsPalette(isSystemInDarkTheme())

/** The same tokens for a named look: the app's theme (KosmosTheme) and its test read them here. */
internal fun agentsPalette(dark: Boolean): AgentsPalette {
    fun pair(light: Long, darkHex: Long) = pick(dark, light, darkHex)
    return AgentsPalette(
        ground = pair(0xfaf9f7, 0x0c0d0f), card = pair(0xffffff, 0x17191c), primary = pair(0x14161a, 0xf5f5f4),
        secondary = pair(0x4a4f57, 0xa9adb3), separator = pair(0xe3e1dc, 0x2a2d31), avatarFill = pair(0xece7dd, 0x252529),
        avatarLetter = pair(0x4a4f57, 0xc7c7cc), banner = pair(0xf3efe6, 0x1c1f23),
        on = pair(0x1f7a4d, 0x4ade80), quiet = pair(0xa9adb3, 0x6e7278), dark = dark,
    )
}

// First connect, nothing shown yet (spec frame 3): the board's dots and "Connecting…", as BoardStates.reaching.
@Composable
private fun Reaching(p: AgentsPalette) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
    ) {
        AndroidView(factory = { ctx -> SweepDots(ctx) })
        Text("Connecting…", color = p.secondary, fontSize = 15.sp)
    }
}

// No agents (spec frame 4): no list.
@Composable
private fun NoAgents(p: AgentsPalette) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
        Text("No agents yet", color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.semantics { heading() })
        Text("It takes a few steps, and you can stop at any point.", color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center)
        // TODO(kosmos#8046 slice 2b): the iPhone's "Make an agent" button (AgentsView.noAgents, kosmos#8783/#8954) and the
        // + at the top right (kosmos#7266) are the create flow, not ported in this slice.
    }
}

// The Mac not answering with no list to show: the failure page, as BoardStates' .unreachable (Try again).
@Composable
private fun Unreachable(p: AgentsPalette, onRetry: () -> Unit) {
    Column(
        modifier = Modifier.fillMaxSize().padding(24.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp, Alignment.CenterVertically),
    ) {
        Text(ShellLoad.macUnreachableTitle(null), color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() })
        Text(ShellLoad.macUnreachableMessage(null), color = p.secondary, fontSize = 15.sp, textAlign = TextAlign.Center)
        // The app's tint is ink (near-white in dark), so the label takes the card colour to stay readable.
        Button(onClick = onRetry, colors = ButtonDefaults.buttonColors(containerColor = p.primary, contentColor = p.card)) {
            Text("Try again")
        }
    }
}

@Composable
private fun AgentList(
    feed: Agents.Feed,
    images: Map<String, ImageBitmap>,
    p: AgentsPalette,
    onOpen: (Agents.Agent) -> Unit,
    notifyAsk: NotifyAsk?,
    listState: LazyListState,
    muted: Set<String>,
    muteNote: String?,
    onDismissMuteNote: () -> Unit,
) {
    val stale = feed.stale
    val context = LocalContext.current
    Column(Modifier.fillMaxSize()) {
        // kosmos#11485: a save that did not do what was asked, named by agent, pinned above the list so it is in sight
        // wherever the list is scrolled; a tap puts it away, and it clears itself once the list shows what was asked.
        // The live region is the box, composed whether or not a note shows, so the note arrives as a change inside it.
        Box(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }) {
            if (muteNote != null) {
                Text(
                    muteNote, color = p.primary, fontSize = 13.sp,
                    modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 16.dp)
                        .heightIn(min = 48.dp)
                        .background(p.banner, RoundedCornerShape(10.dp))
                        .clickable(onClickLabel = "Dismiss", role = Role.Button, onClick = onDismissMuteNote)
                        .padding(horizontal = 14.dp, vertical = 10.dp)
                        .wrapContentHeight(Alignment.CenterVertically),
                )
            }
        }
        LazyColumn(state = listState, modifier = Modifier.weight(1f).fillMaxWidth(), contentPadding = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
            // Above the list, as the iPhone's first section (AgentsView.list). The host offers it only over a current list.
            if (notifyAsk != null) item(key = Agents.notifyAskKey) { NotifyAskCard(notifyAsk, p) }
            if (stale) {
                item(key = Agents.bannerKey) {
                    // Lost while open (spec frames 5 and 6), with the time of the last good read in the system's format.
                    val checked = feed.updatedAt?.let {
                        " Last checked " + android.text.format.DateFormat.getTimeFormat(context).format(java.util.Date(it)) + "."
                    } ?: ""
                    Text(
                        Agents.notUpdatingWords(feed.unreachable) + checked,
                        color = p.secondary, fontSize = 13.sp,
                        modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
                            .background(p.banner, RoundedCornerShape(10.dp)).padding(horizontal = 14.dp, vertical = 10.dp),
                    )
                }
            }
            itemsIndexed(feed.agents, key = { _, a -> Agents.rowKey(a.session) }) { i, agent ->
                val first = i == 0
                val last = i == feed.agents.lastIndex
                val shape = RoundedCornerShape(
                    topStart = if (first) 10.dp else 0.dp, topEnd = if (first) 10.dp else 0.dp,
                    bottomStart = if (last) 10.dp else 0.dp, bottomEnd = if (last) 10.dp else 0.dp,
                )
                Column(modifier = Modifier.fillMaxWidth().clip(shape).background(p.card)) {
                    AgentRow(agent, images[agent.session], stale, p, muted = agent.session in muted) { onOpen(agent) }
                    // The separator starts at the text: 16 + picture + 12 from the card edge.
                    if (!last) HorizontalDivider(modifier = Modifier.padding(start = 68.dp), color = p.separator, thickness = 0.5.dp)
                }
            }
        }
    }
}

@Composable
private fun AgentRow(agent: Agents.Agent, picture: ImageBitmap?, stale: Boolean, p: AgentsPalette, muted: Boolean = false, onClick: () -> Unit) {
    // kosmos#7342: the pill's word (Issue on a red pill that would say Idle or Working); a list not updating keeps the
    // plain word, as its pill is grey.
    val word = if (stale) Agents.statusWord(agent) else Agents.pillWord(agent)
    val pill = Agents.pill(agent)
    val showPill = (stale && !Agents.quietBlocked(agent)) || pill != null
    val bubble = if (stale) null else Agents.noticeBubbleText(Agents.noticeCount(agent))
    val label = Agents.rowLabel(agent, stale, muted)
    val open = onClick
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clearAndSetSemantics {
                contentDescription = label
                role = Role.Button
                this.onClick(label = "Opens the chat") { open(); true }
            }
            .clickable(onClickLabel = "Opens the chat", role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp)
            .defaultMinSize(minHeight = 40.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Avatar(agent.name, picture, if (stale) Agents.Presence.UNSURE else Agents.presence(agent), p)
        Spacer(Modifier.width(12.dp))
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(agent.name, color = p.primary, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                // kosmos#11485: muted, as the desktop's and iPhone's lists mark it; the row's label says it in words.
                if (muted) {
                    Spacer(Modifier.width(6.dp))
                    Canvas(Modifier.size(13.dp)) { drawBell(p.secondary, slashed = true) }
                }
            }
            // The row's role line is `role`, as AgentRow draws it (profileRole is the By role order's, not ported).
            agent.role?.let { Text(it, color = p.secondary, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        }
        Spacer(Modifier.width(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
            // Not updating: every row keeps its last word in a grey pill, Idle included, so no row reads as current.
            if (showPill) StatusPill(word, if (stale) Agents.Pill.CANT_TELL else pill ?: Agents.Pill.CANT_TELL, p)
            bubble?.let { NoticeBubble(it) }
        }
    }
}

/** The picture (or its first letter) with the presence dot (kosmos#7341): green while it runs, grey when stopped,
 *  hollow when Kosmos cannot tell (and on a list not updating). */
@Composable
private fun Avatar(name: String, image: ImageBitmap?, presence: Agents.Presence, p: AgentsPalette) {
    Box(modifier = Modifier.size(AGENT_AVATAR_DP.dp)) {
        if (image != null) {
            Image(image, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(AGENT_AVATAR_DP.dp).clip(CircleShape))
        } else {
            Box(modifier = Modifier.size(AGENT_AVATAR_DP.dp).clip(CircleShape).background(p.avatarFill), contentAlignment = Alignment.Center) {
                Text(firstLetter(name), color = p.avatarLetter, fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
            }
        }
        val dot = Modifier.align(Alignment.BottomEnd).offset(x = 1.dp, y = 1.dp).size(12.dp)
        if (presence == Agents.Presence.UNSURE) {
            // Hollow: a ring of the quiet grey on the card colour, as the board's pjd-unk.
            Box(dot.border(2.dp, p.card, CircleShape).padding(2.dp).border(1.5.dp, p.quiet, CircleShape).clip(CircleShape).background(p.card))
        } else {
            Box(dot.border(2.dp, p.card, CircleShape).padding(2.dp).clip(CircleShape).background(p.presence(presence)))
        }
    }
}

/** The picture's side in the row, in dp. */
const val AGENT_AVATAR_DP = 40

/**
 * An agent's picture decoded for a [targetPx] circle: its size read first, then decoded at Agents.sampleSize, so a large
 * photo is never decoded whole. Call it off the main thread. null when the bytes are not an image.
 */
fun decodeAvatar(bytes: ByteArray, targetPx: Int): ImageBitmap? = runCatching {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return@runCatching null
    val options = BitmapFactory.Options().apply { inSampleSize = Agents.sampleSize(bounds.outWidth, bounds.outHeight, targetPx) }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)?.asImageBitmap()
}.getOrNull()

/** One status pill, 20 tall and fully round, 12 semibold with 8 sides (kosmos#7342). Working's three dots are drawn
 *  still: the board's moving wave (WorkingDots, kosmos#7427) is not ported in this slice. */
@Composable
private fun StatusPill(word: String, pill: Agents.Pill, p: AgentsPalette) {
    val ink = p.pillWord(pill)
    Row(
        modifier = Modifier.background(p.pillGround(pill), RoundedCornerShape(50)).defaultMinSize(minHeight = 20.dp).padding(horizontal = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        if (pill == Agents.Pill.WORKING) {
            Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                repeat(3) { Box(Modifier.size(4.dp).clip(CircleShape).background(ink)) }
            }
        }
        Text(word, color = ink, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, maxLines = 1)
    }
}

/** The system red with white bold numerals, 20 tall and at least 20 wide (kosmos#7342, Mona Lisa). */
@Composable
private fun NoticeBubble(text: String) {
    Box(
        modifier = Modifier.defaultMinSize(minWidth = 20.dp).height(20.dp).background(Color(0xffff3b30), RoundedCornerShape(50)).padding(horizontal = 6.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(text, color = Color.White, fontSize = 12.sp, fontWeight = FontWeight.Bold)
    }
}

/** The avatar's letter: the name's first code point (a whole emoji or supplementary letter, never half a surrogate pair),
 *  upper-cased. */
internal fun firstLetter(name: String): String {
    if (name.isEmpty()) return ""
    return name.substring(0, name.offsetByCodePoints(0, 1)).uppercase()
}

/**
 * kosmos#10105: the notification ask's two answers. [allow] shows Android's own box, or the app's notification settings
 * when Android has no box to show; [notNow] hides the ask for good.
 */
class NotifyAsk(val allow: () -> Unit, val notNow: () -> Unit)

/**
 * kosmos#10105: the one ask to turn notifications on, with the iPhone's words (AgentsView.notifyAsk, kosmos#9671).
 * The buttons sit side by side, wrap onto two lines when they do not fit (a narrow phone, a larger text size), and stack
 * full width at the largest text sizes, so neither label is squeezed (the iPhone's review 1). The iPhone stacks them at
 * their own width; full width here is deliberate, matching Material's stacked buttons. A plain Row would give the
 * second button only what the first left over.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun NotifyAskCard(ask: NotifyAsk, p: AgentsPalette) {
    val stacked = LocalDensity.current.fontScale >= 1.5f
    Column(
        modifier = Modifier.fillMaxWidth().padding(bottom = 16.dp).clip(RoundedCornerShape(10.dp)).background(p.card)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text("Get notifications from your agents", color = p.primary, fontSize = 17.sp, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.semantics { heading() })
        Text("Kosmos will notify you when an agent sends you a message or needs something from you.", color = p.secondary,
            fontSize = 15.sp)
        val wide = if (stacked) Modifier.fillMaxWidth() else Modifier
        val allow: @Composable () -> Unit = {
            // The app's tint is ink (near-white in dark), so the label takes the card colour to stay readable.
            Button(onClick = ask.allow, modifier = wide, colors = ButtonDefaults.buttonColors(containerColor = p.primary, contentColor = p.card)) {
                Text("Turn on notifications")
            }
        }
        val notNow: @Composable () -> Unit = {
            OutlinedButton(onClick = ask.notNow, modifier = wide, colors = ButtonDefaults.outlinedButtonColors(contentColor = p.primary)) {
                Text("Not now")
            }
        }
        if (stacked) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { allow(); notNow() }
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                allow(); notNow()
            }
        }
    }
}
