package io.kosmos.app.chat

import io.kosmos.app.board.Chat

/**
 * kosmos#11691 (slice 1 of kosmos#11642, Android): Talk mode's decisions, kept apart from the microphone and the voice so
 * they are tested on the JVM (TalkLogicTest). The same loop and the same words as the iPhone's TalkLogic.swift
 * (kosmos#11644), so the two phones behave alike:
 *
 * the person talks; when they stop, a short quiet starts a visible countdown; at its end the words are sent through the
 * chat's own send; the agent's reply is read aloud with the phone's own voice; then the microphone opens again. A
 * permission question is read aloud and waits for a tap (a misheard "yes" must never approve anything).
 */
object Talk {
    /** Quiet after the last word before the countdown starts, in milliseconds, and the countdown shown after it. */
    const val QUIET_MS = 1500L
    const val COUNTDOWN = 2
    /** Characters read aloud, cut at a sentence end: the board's own Conversation mode limit (CONV_MAX, kosmos#5624). */
    const val READ_MAX = 600
    /** Times in a row the microphone may end by itself with nothing heard before Talk ends (a phone left on a table). */
    const val QUIET_RESTARTS = 6
    /** Listening this long with nothing said ends Talk too: Android 13's one session across pauses may never end by itself. */
    const val QUIET_END_MS = 60_000L
    /** Nothing happening this long while waiting (an agent that never answers, a pause for typing) ends Talk too. */
    const val IDLE_END_MS = 10 * 60_000L
    /** A single reading longer than this means the voice engine never said it finished: Talk ends. */
    const val READING_END_MS = 5 * 60_000L

    sealed class Phase {
        object Off : Phase()
        /** The microphone is open. */
        object Listening : Phase()
        /** "Sending in N": talking again cancels it. */
        data class Counting(val left: Int) : Phase()
        /** Sent; the agent has not answered yet. */
        object Waiting : Phase()
        /** The agent's reply is being read aloud. */
        object Reading : Phase()
        /** A permission question was read; it waits for a tap on its buttons. */
        object TapToAnswer : Phase()
        /** The chat refused the send (its reason is under the box); no countdown until asked. */
        object NotSent : Phase()
    }

    /**
     * Whether the person has said anything since the microphone opened: the box differs from what was in it then. A draft
     * already in the box never starts a send by itself; once words are added, it goes with them, as it would by hand.
     */
    fun added(box: String, start: String): Boolean {
        val now = box.trim()
        return now.isNotEmpty() && now != start.trim()
    }

    /**
     * The countdown at [nowMs]: null while still listening (nothing heard, or not quiet long enough yet), 0 when it is time
     * to send, otherwise the whole seconds left. [heardAtMs] is when the words in the box last changed.
     */
    fun countdownLeft(words: String, heardAtMs: Long?, nowMs: Long): Int? {
        if (heardAtMs == null || words.isBlank()) return null
        val quietFor = nowMs - heardAtMs
        if (quietFor < QUIET_MS) return null
        val leftMs = COUNTDOWN * 1000L - (quietFor - QUIET_MS)
        return if (leftMs > 0) ((leftMs + 999) / 1000).toInt() else 0
    }

    /**
     * Whether a permission row is still waiting for its answer, as the chat decides it: the newest question or permission
     * row, and either its buttons are live or the agent's own state is a wait on the person.
     */
    fun asking(permission: Boolean, newestAsk: Boolean, liveButtons: Boolean, agentWaiting: Boolean): Boolean =
        permission && newestAsk && (liveButtons || agentWaiting)

    /** One chat row, as much of it as Talk needs. [asking]: a permission not answered yet. [buttons]: the phone draws them. */
    data class Row(val id: String, val fromAgent: Boolean, val text: String, val asking: Boolean = false, val buttons: Boolean = false)

    sealed class Next {
        object None : Next()
        data class Read(val id: String, val text: String) : Next()
        data class AskTap(val id: String, val text: String) : Next()
    }

    /**
     * What to do with the rows now. A permission still asking that was not asked aloud yet comes first, even one already
     * read as words or on screen when Talk started. Otherwise the newest agent row not read yet ([read] holds the rows on
     * screen at the start and every row read since); only the newest, as the board's Conversation mode does.
     */
    fun next(rows: List<Row>, read: Set<String>, asked: Set<String>, agent: String): Next {
        rows.lastOrNull { it.fromAgent && it.asking && it.id !in asked }?.let { ask ->
            return Next.AskTap(ask.id, permissionLine(agent, spoken(ask.text), ask.buttons))
        }
        val row = rows.lastOrNull { it.fromAgent && !it.asking && it.id !in read } ?: return Next.None
        val said = spoken(row.text)
        return if (said.isEmpty()) Next.None else Next.Read(row.id, said)
    }

    /**
     * The chat's rows as Talk reads them, as the iPhone's ChatView.talkRows: a permission still waiting is answered by a
     * tap only (newest ask row, live buttons or the agent waiting on the person). [buttons] is set only where the phone
     * draws a Yes: a No-only request is answered on the computer.
     */
    fun rows(thread: Chat.Thread?, waiting: Boolean, approval: Boolean): List<Row> {
        val rows = thread?.rows ?: return emptyList()
        val newestAsk = rows.lastOrNull { it.wayThrough == Chat.WayThrough.QUESTION || it.wayThrough == Chat.WayThrough.PERMISSION }?.id
        val choices = Chat.liveChoices(thread)
        val live = choices != null
        val yesHere = live && choices?.denyOnly != true
        return rows.map { row ->
            val permission = row.wayThrough == Chat.WayThrough.PERMISSION ||
                (row.wayThrough == Chat.WayThrough.QUESTION && (row.permission != null || row.denyOnly != null || approval))
            val asks = asking(permission && !row.reported, row.id == newestAsk, live, waiting)
            Row(row.id, row.who == Chat.Who.AGENT, row.text, asks, asks && yesHere)
        }
    }

    /**
     * The rows marked read when [id] is read: it and every agent reply before it, so an older reply that came during a
     * reading is never read after the newer one ("only the newest", as the board's Conversation mode).
     */
    fun readThrough(rows: List<Row>, id: String): Set<String> {
        val at = rows.indexOfFirst { it.id == id }
        if (at < 0) return setOf(id)
        return rows.subList(0, at + 1).filter { it.fromAgent && !it.asking }.map { it.id }.toSet() + id
    }

    /** Whether the permission row Talk is waiting on has been answered (or has gone): then Talk waits for the reply. */
    fun answered(id: String, rows: List<Row>): Boolean = rows.firstOrNull { it.id == id }?.asking != true

    /** Where to answer: a tap where the phone has the buttons, else the computer. */
    fun permissionLine(agent: String, said: String, buttons: Boolean): String {
        val what = if (said.isEmpty()) "" else " $said"
        return "$agent is asking permission.$what " + if (buttons) "Answer with a tap on the screen." else "Answer it on your computer."
    }

    /**
     * The words read aloud for a message: a code block is announced, never spelled out (inline code keeps its words); a
     * link is "a link"; markdown marks go (an underscore inside a word stays); long text is cut at a sentence end within
     * READ_MAX, and says the rest is on screen.
     */
    fun spoken(text: String): String {
        var s = text
        s = Regex("```[\\s\\S]*?(```|$)").replace(s, " (code on screen) ")
        s = Regex("`([^`\\n]*)`").replace(s, "$1")
        s = Regex("\\[([^\\]\\n]+)\\]\\((https?://[^)\\s]+)\\)").replace(s, "$1")
        s = Regex("https?://\\S+").replace(s, "a link")
        s = Regex("(?m)^\\s{0,3}(#{1,6}\\s+|>\\s?|[-*+]\\s+)").replace(s, "")
        s = Regex("[*~]{1,3}|(?<!\\w)_{1,3}|_{1,3}(?!\\w)").replace(s, "")
        s = Regex("\\s+").replace(s, " ").trim()
        if (s.length <= READ_MAX) return s
        val head = s.substring(0, READ_MAX)
        val end = listOf(". ", "! ", "? ").maxOf { head.lastIndexOf(it) }
        if (end > READ_MAX / 3) return head.substring(0, end + 1) + " The rest is on screen."
        val sp = head.lastIndexOf(' ')
        return (if (sp > 0) head.substring(0, sp) else head) + ". The rest is on screen."
    }

    /** The line in the Talk bar, which TalkBack also reads. */
    fun barLine(phase: Phase, agent: String): String = when (phase) {
        Phase.Off -> ""
        Phase.Listening -> "Listening. Talk, then pause to send."
        is Phase.Counting -> "Sending in ${phase.left}"
        Phase.Waiting -> "Sent. Waiting for $agent."
        Phase.Reading -> "Reading $agent’s reply"
        Phase.TapToAnswer -> "$agent is asking permission. Answer it above."
        Phase.NotSent -> "Not sent. Check the words, then try again or cancel."
    }

    /**
     * Why Talk cannot start, in words; null when it can. Talk is on-device only (kosmos#11642): a phone with no on-device
     * recognition for its language is refused, never sent to a server.
     */
    fun refusal(allowed: Boolean, recognizer: Boolean, onDevice: Boolean, voice: Boolean, newEnough: Boolean = true): String? = when {
        // What the phone cannot do comes first: no microphone question for a phone that could never do Talk (review 3).
        !recognizer -> "Talk is not available on this phone."
        !newEnough -> "Talk needs Android 12 or newer, for speech recognition on the phone itself."
        !allowed -> "Talk needs the microphone. Allow it for Kosmos in Settings."
        !onDevice -> "Talk needs speech recognition on this phone itself, which it does not have for this language."
        !voice -> "Talk needs a voice on this phone to read replies aloud, and it has none for this language."
        else -> null
    }
}
