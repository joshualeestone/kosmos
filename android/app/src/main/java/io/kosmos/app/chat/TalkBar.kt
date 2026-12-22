package io.kosmos.app.chat

import android.Manifest
import android.content.pm.PackageManager
import android.view.WindowManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import io.kosmos.app.board.Chat

/**
 * kosmos#11691: Talk in one direct conversation. Ends when the chat goes away or the app leaves the screen (the iPhone
 * ends it on leaving the conversation too). [send] is the chat's own send, as a press of Send; [refused] says the send
 * left a line under the box instead of going.
 */
@Composable
internal fun rememberTalk(
    session: String, thread: Chat.Thread?, waiting: Boolean, approval: Boolean, draft: String,
    currentDraft: () -> String, onDraft: (String) -> Unit, send: () -> Unit, refused: () -> Boolean,
): TalkHost {
    val context = LocalContext.current
    val talk = remember(session) { TalkMode(context.applicationContext) }
    val window = context.findActivity()?.window
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(talk, lifecycle) {
        // Said, so the bar keeps a line and TalkBack reads it (the iPhone says "Talk ended" too).
        val leave = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_STOP) talk.end("Talk ended") }
        lifecycle.addObserver(leave)
        onDispose { lifecycle.removeObserver(leave); talk.release() }
    }
    val rows = remember(thread, waiting, approval) { Talk.rows(thread, waiting, approval) }
    // Only while on: rows, buttons and the agent's state; the box after every change (dictated or typed).
    LaunchedEffect(talk.on, rows) { if (talk.on) talk.rowsChanged(rows) }
    LaunchedEffect(talk.on, draft) { if (talk.on) talk.boxChanged(draft) }
    val now = rememberUpdatedState(TalkNow(rows, send, refused, thread, currentDraft, onDraft, window))
    val begin: (Boolean, String) -> Unit = { allowed, agent ->
        talk.start(allowed, agent, { now.value.rows }, { now.value.box() }, { now.value.setBox(it) }, { now.value.send() }, { now.value.refused() }) { on ->
            if (on) now.value.window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else now.value.window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }
    // Kept through a rotation while the system's permission dialog is up.
    var pendingAgent by rememberSaveable(session) { mutableStateOf("") }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted -> begin(granted, pendingAgent) }
    LaunchedEffect(talk) { talk.prepare() }
    return remember(talk) {
        TalkHost(talk) { agent ->
            if (talk.on) talk.end()
            // Not before the conversation is read: its rows on screen are what Talk must not read aloud (review 2).
            else if (now.value.thread == null) talk.refuse("Talk starts once the conversation has loaded.")
            // What the phone cannot do, before asking for the microphone (review 3). A voice that failed is tried again
            // first, so one installed since is found (review 7).
            else if (talk.prepare().let { talk.cannot() }?.also { talk.refuse(it) } != null) Unit
            else if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) begin(true, agent)
            else { pendingAgent = agent; ask.launch(Manifest.permission.RECORD_AUDIO) }
        }
    }
}

/** What Talk reads at the moment it acts, never the first screen's copies (review 5). */
private class TalkNow(
    val rows: List<Talk.Row>, val send: () -> Unit, val refused: () -> Boolean, val thread: Chat.Thread?,
    val box: () -> String, val setBox: (String) -> Unit, val window: android.view.Window?,
)

internal class TalkHost(val talk: TalkMode, val toggle: (agent: String) -> Unit)

/** Talk in the chat's top bar, as the iPhone has it in the header (never in the input box, Josh 10-09). */
@Composable
internal fun TalkButton(p: ChatPalette, on: Boolean, onClick: () -> Unit) {
    val label = if (on) "End Talk" else "Talk"
    Box(
        Modifier.size(44.dp).clip(CircleShape).clickable(role = Role.Button, onClickLabel = label, onClick = onClick)
            .semantics { contentDescription = label },
        contentAlignment = Alignment.Center,
    ) {
        // A waveform drawn, not a font glyph (no icon set is bundled); crossed out while on.
        val tint = if (on) p.link else p.secondary
        Canvas(Modifier.size(20.dp)) {
            val stroke = 2.dp.toPx()
            val bars = listOf(0.35f, 0.75f, 1f, 0.6f, 0.4f)
            val gap = size.width / (bars.size + 1)
            bars.forEachIndexed { i, h ->
                val x = gap * (i + 1)
                val half = size.height * h / 2
                drawLine(tint, Offset(x, size.height / 2 - half), Offset(x, size.height / 2 + half), strokeWidth = stroke, cap = StrokeCap.Round)
            }
            if (on) drawLine(tint, Offset(0f, size.height), Offset(size.width, 0f), strokeWidth = stroke, cap = StrokeCap.Round)
        }
    }
}

/** The bar above the box while Talk is on (or has a line to say): its state, which TalkBack reads, and its buttons. */
@Composable
internal fun TalkBar(talk: TalkMode, agent: String, p: ChatPalette) {
    val phase = talk.phase
    val line = talk.note ?: if (talk.typing) "Typing. Send it yourself, or press Talk to talk again." else Talk.barLine(phase, agent)
    Row(
        Modifier.fillMaxWidth().background(p.banner).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Announced by TalkBack only while the microphone is closed: "Listening" or "Sending in 2" said through the
        // speaker would be heard by the open microphone and typed into the box (review 1), so those are shown only.
        // While open, the line also offers TalkBack nothing that changes, so a focused line is not re-read either (review 3).
        // Reading is not announced: the voice is already speaking.
        val micOpen = talk.note == null && !talk.typing && (phase == Talk.Phase.Listening || phase is Talk.Phase.Counting)
        val quietLine = micOpen || (talk.note == null && phase == Talk.Phase.Reading)
        Text(line, color = p.primary, fontSize = 14.sp,
            modifier = Modifier.weight(1f).then(
                if (micOpen) Modifier.clearAndSetSemantics { contentDescription = "Talk is on" }
                else Modifier.semantics { if (!quietLine) liveRegion = LiveRegionMode.Polite },
            ))
        if (phase is Talk.Phase.Counting || phase == Talk.Phase.NotSent) {
            BarButton("Cancel", p) { talk.cancelSend() }
            BarButton(if (phase == Talk.Phase.NotSent) "Try again" else "Send", p, strong = true) { talk.sendNow() }
        }
        if (phase == Talk.Phase.Waiting && !talk.speaking) BarButton("Talk", p) { talk.talkNow() }
        if (talk.speaking) BarButton("Stop", p) { talk.stopReading() }
        if (talk.on) BarButton("End", p) { talk.end() }
        else BarButton("Close", p) { talk.dismissNote() }
    }
}

@Composable
private fun BarButton(label: String, p: ChatPalette, strong: Boolean = false, onClick: () -> Unit) {
    // 44 dp each way: a finger's size, as the iPhone's TalkBar (minHeight 44).
    Box(
        Modifier.heightIn(min = 44.dp).widthIn(min = 44.dp).clip(RoundedCornerShape(8.dp))
            .clickable(role = Role.Button, onClick = onClick).padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Text(label, color = p.link, fontSize = 15.sp, fontWeight = if (strong) FontWeight.SemiBold else FontWeight.Normal)
    }
}
