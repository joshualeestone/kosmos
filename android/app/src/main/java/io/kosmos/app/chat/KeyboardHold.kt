package io.kosmos.app.chat

/**
 * kosmos#8046: the bookkeeping of the chat's keyboard hold on one window (ChatScreen.KeyboardLeftToTheChat), kept
 * apart from the window so it is unit-tested. Main thread only.
 *
 * The window's own mode is read once, by the first chat to hold it, and kept until the last lets go, so a chat closing
 * and another opening in one frame cannot read the first one's setting as the original. The restore is posted and asks
 * [restoreDue] after both the leaving and the entering chat have run, in either order.
 */
internal class KeyboardHold {
    private var count = 0
    private var original: Int? = null

    /** A chat starts holding the window, whose mode is [current] now. */
    fun enter(current: Int) {
        if (count++ == 0 && original == null) original = current
    }

    /** A chat lets go; only after its [enter] (one DisposableEffect pairs them). */
    fun leave() {
        check(count > 0) { "a keyboard hold let go that was never taken" }
        count--
    }

    /** Whether any chat holds the window. */
    val held: Boolean get() = count > 0

    /** In the posted restore: the original mode to put back, once, when no chat holds the window; otherwise null. */
    fun restoreDue(): Int? = if (count == 0) original?.also { original = null } else null

    companion object {
        /** The adjust part of the soft-input mode (WindowManager.LayoutParams.SOFT_INPUT_MASK_ADJUST). */
        const val MASK_ADJUST = 0xf0

        /** [mode] with its adjust part set to [adjust], every other bit (the keyboard's state) kept. */
        fun withAdjust(mode: Int, adjust: Int): Int = (mode and MASK_ADJUST.inv()) or (adjust and MASK_ADJUST)
    }
}
