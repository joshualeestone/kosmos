package io.kosmos.app.board

/**
 * kosmos#8046 audit item 10 (slice I): pulling the chat up past its newest message reads it now, ported from the iPhone's
 * PullRefreshLogic.swift (kosmos#8078, #8072) with its numbers. What a pull does, with no Compose, so a test can run it:
 * the screen feeds it how far past the end the list is pulled and whether a finger is on it, and does what it answers.
 *
 * A read starts only when a finger lets go at least [threshold] past the end. Not from a fling that runs past it (no
 * finger on it), not from a pull brought back under the threshold before letting go, and not while a pull's read is out
 * ([Phase.Refreshing]) or before the list is back at its end after one ([Phase.Settling]).
 */
class ChatPull {
    enum class Phase {
        Idle,
        /** A finger is on it, past the end, short of the threshold. */
        Pulling,
        /** A finger is on it, past the threshold: letting go now reads. */
        Armed,
        /** The read is out. */
        Refreshing,
        /** The read ended; nothing starts until the list is back at its end. */
        Settling,
    }

    var phase: Phase = Phase.Idle
        private set

    /** The list moved: [pulled] past its end (0 when not past it), [dragging] while a finger is on it. True when this move
     *  just armed it, the moment for a light tap. */
    fun moved(pulled: Float, dragging: Boolean): Boolean {
        when (phase) {
            Phase.Refreshing -> return false
            Phase.Settling -> { if (pulled <= 0f) phase = Phase.Idle; return false }
            Phase.Idle, Phase.Pulling, Phase.Armed -> {
                if (pulled <= 0f) { phase = Phase.Idle; return false }
                // An armed pull waits for its finger's release (which may be told after a move with no finger), as the
                // iPhone's; anything else with no finger on it is a fling, and draws nothing.
                if (!dragging) { if (phase != Phase.Armed) phase = Phase.Idle; return false }
                val wasArmed = phase == Phase.Armed
                phase = if (pulled >= threshold) Phase.Armed else Phase.Pulling
                return phase == Phase.Armed && !wasArmed
            }
        }
    }

    /** The finger let go. True when the read should start now. */
    fun released(): Boolean {
        if (phase != Phase.Armed) { if (phase == Phase.Pulling) phase = Phase.Idle; return false }
        phase = Phase.Refreshing
        return true
    }

    /** The pull stopped counting before its finger let go (a search opened, or a new line took the end off screen): it
     *  reads nothing on release. A read already out is left to end. */
    fun dropped() {
        if (phase == Phase.Pulling || phase == Phase.Armed) phase = Phase.Idle
    }

    /** The read ended, or the longest hold passed. True the first time only: the dots go then. */
    fun ended(): Boolean {
        if (phase != Phase.Refreshing) return false
        phase = Phase.Settling
        return true
    }

    companion object {
        /** How far past the end to pull, in dp (the iPhone's 72 pt), for letting go to read. */
        const val threshold = 72f
        /** The least time the dots stay after letting go, so a read that answers at once is still seen. */
        const val leastShowMs = 600L
        /** The longest the dots stay: the read may go on, but a person offline gets the list back. */
        const val longestHoldMs = 20_000L
        /** The dots' alpha from which they count as seen: the working line goes then (the iPhone's seenAlpha). */
        const val seenAlpha = 0.25f

        /** How much of the dots to show: none at the start of a pull, all of them by the threshold, and all while reading. */
        fun shown(pulled: Float, refreshing: Boolean): Float = if (refreshing) 1f else (pulled / threshold).coerceIn(0f, 1f)
    }
}
