package io.kosmos.app.chat

import android.annotation.SuppressLint
import android.os.Build
import android.view.HapticFeedbackConstants
import android.view.View
import io.kosmos.app.board.Chat
import io.kosmos.app.board.ChatPoller
import kotlinx.coroutines.flow.Flow

/**
 * kosmos#8046 audit item 10, ported from the iPhone's Haptics.swift (kosmos#8246, Josh 11-08 07:53, picks 1, 3, 4): the
 * chat's taps for what the person does, in one place, so each action's feel is decided once. Not a tap per incoming
 * message, per streamed line, or while scrolling or typing; pick 2 (task done) is not built on the iPhone either, and
 * pick 5 (the swipe that stars an agent) belongs to the Agents list, not the chat. The iPhone's room post (RoomView) and
 * sign-in (SignInView) taps are not ported here either: this card is the chat's.
 *
 * Each tap goes through View.performHapticFeedback WITHOUT FLAG_IGNORE_GLOBAL_SETTING, so the phone's own touch feedback
 * setting (Settings > Sound and vibration > Vibration and haptics > Touch feedback, the system setting
 * haptic_feedback_enabled) silences all of it, as iOS's System Haptics switch does on the iPhone. Kosmos adds no setting
 * of its own. No VIBRATE permission is needed for this call, and the app asks for none.
 *
 * Two differences from the iPhone, both deliberate: a press or send that finds the session ended hands back to sign in
 * (ChatPoller.press returns null) and stays silent, where the iPhone reads it as a refusal and buzzes; and the host's
 * view is the one the chat was shown in, so a tap whose answer lands after a recreation (a light/dark switch) or
 * after the chat closed goes to a
 * view no longer on screen, where the phone plays nothing (that view is held only until the answer, at most one request
 * and one read).
 */
object ChatHaptics {
    enum class Feel { SENT, DECIDED, FAILED }

    /** The phone's constant for each feel at [sdk]. CONFIRM and REJECT came in Android 11 (API 30); before that the
     *  nearest older ones. Tested. */
    // CONFIRM and REJECT are compile-time ints inlined into the app, used only behind the sdk check below, which lint's
    // version flow cannot see through a parameter.
    @SuppressLint("InlinedApi")
    fun constant(feel: Feel, sdk: Int = Build.VERSION.SDK_INT): Int = when (feel) {
        // Pick 4, a very light tap as a message goes (the iPhone's light impact at 0.6).
        Feel.SENT -> HapticFeedbackConstants.CONTEXT_CLICK
        // Pick 1, a firm tap once an Allow or Deny has gone (the iPhone's medium impact).
        Feel.DECIDED -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
        // Pick 3, the phone's own error pattern when something the person did fails (the iPhone's .error notification).
        Feel.FAILED -> if (sdk >= Build.VERSION_CODES.R) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
    }

    private fun tap(view: View, feel: Feel) { view.performHapticFeedback(constant(feel)) }

    /** Pick 4: a send past the screen's own checks (Chat.submit), before it goes. */
    fun sent(view: View) = tap(view, Feel.SENT)

    /** Pick 1: an Allow or Deny answer that has gone. */
    fun decided(view: View) = tap(view, Feel.DECIDED)

    /** Pick 3: a send, an answer or a Try again that failed. */
    fun failed(view: View) = tap(view, Feel.FAILED)

    /** ChatHost's onSend: the light tap as it goes, and the error buzz if the app's own guard kept it back (the words
     *  come back into the box), as ChatView.send. A send that fails later is the pending watch's ([newFailure]). */
    suspend fun sending(view: View, send: suspend () -> Boolean): Boolean {
        sent(view)
        return send().also { if (!it) failed(view) }
    }

    /** kosmos#10699, ChatHost's onAnswer: an answer pressed feels as a send does; a press that would send nothing, nothing. */
    suspend fun answer(view: View, poller: ChatPoller, rowId: String, words: String) {
        if (poller.canAnswer(rowId, words)) sending(view) { poller.answer(rowId, words) }
    }

    /** ChatView.press: the firm tap only when [decides] and the answer is sure to have gone (not on the arming press, not
     *  when not sure, not when nothing went); the error buzz on any press refused. */
    fun pressed(view: View, result: Chat.PressResult?, decides: Boolean) = when {
        result == Chat.PressResult.Sent && decides -> decided(view)
        result is Chat.PressResult.Refused -> failed(view)
        else -> {}
    }

    /** ChatHost's onPress, run in the poller's scope (Dispatchers.Main.immediate, started from the tap on the main
     *  thread): [decides] is read from the conversation before the first suspension, so at the tap; the tap or buzz
     *  comes with the press's result, before the read after it (ChatPoller.press's onResult). */
    suspend fun press(view: View, poller: ChatPoller, option: Chat.ChoiceOption, choices: Chat.Choices, macName: String?) {
        val d = decides(option, choices, poller.state.value.thread)
        poller.press(option, choices, macName) { pressed(view, it, d) }
    }

    /** ChatHost's onRetryRow: the error buzz when a row's Try again was refused (ChatView.tryAgain's out.refused). */
    suspend fun retryRow(view: View, poller: ChatPoller, row: Chat.Row) { if (poller.retryRow(row)) failed(view) }

    /** Whether a press of [option] is an Allow or Deny on a request's card, or the deny-only card's No (ChatView's
     *  `decided`): read from the live ask of [thread] at the press, as Chat.shape draws it. A question's plain buttons
     *  and a card's "more" options are not (pick 1 is the card's Allow and Deny). Tested. */
    fun decides(option: Chat.ChoiceOption, choices: Chat.Choices, thread: Chat.Thread?): Boolean {
        if (choices.denyOnly) return true
        val row = thread?.let { Chat.liveAsk(it.rows) } ?: return false
        val card = Chat.shape(row, choices) as? Chat.Shape.Card ?: return false
        return option.n == card.buttons.allow.n || option.n == card.buttons.deny.n
    }

    /** Board.failedPendingIDs: the phone-sent messages that failed: refused or no answer, and one kept by the Mac as
     *  failed to deliver. "Not confirmed" and sending are not failures. Tested. */
    fun failedIds(pending: List<Chat.Pending>): Set<String> = pending.mapNotNull {
        when (val s = it.state) {
            is Chat.PendingState.Failed -> it.id
            is Chat.PendingState.KeptUndelivered -> it.id.takeIf { s.note == Chat.failedWords }
            else -> null
        }
    }.toSet()

    /** True when [now] holds a failure [seen] did not: a retry that fails again is a new failure, since it left the set
     *  while it was sending. Tested. */
    fun newFailure(seen: Set<String>, now: Set<String>): Boolean = !seen.containsAll(now)

    /**
     * ChatView's watch: buzzes once as a phone-sent message fails while the chat is in front ([inFront], read at each
     * change, so one that fails while the app is in the background is taken in silently, as on the iPhone). Seeded with
     * the failures already there, so opening a chat never buzzes for an old one. Runs until cancelled (the chat closes).
     */
    suspend fun watchFailures(view: View, pending: Flow<List<Chat.Pending>>, inFront: () -> Boolean) {
        var seen: Set<String>? = null
        pending.collect { list ->
            val now = failedIds(list)
            val before = seen
            if (before != null && inFront() && newFailure(before, now)) failed(view)
            seen = now
        }
    }
}
