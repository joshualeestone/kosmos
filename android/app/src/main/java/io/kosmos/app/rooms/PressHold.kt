package io.kosmos.app.rooms

import io.kosmos.app.shell.AppTabs

/**
 * kosmos#10064 piece 4: a tab press that must move the board off a page opened from Projects ("owed": a board page
 * was over the tab, or the reload under the list is owed) waits while the page it would act on is still on its way,
 * and runs on the page that arrives. Run at once, the board's door would answer on the page being replaced, and the
 * arriving page would sit under the list with no reload owed (the gap rooms-8046's plan deferred to this card).
 *
 * Pure, so every order of events is tested here (PressHoldTest); MainActivity only feeds it the WebView's events.
 *
 * "On its way" covers two hops: a main-frame load not yet finished, and the coordinator's front door (a tapped
 * notification's page), which finishes and then sends the WebView on to the computer by its own script.
 */
object PressHold {

    data class State(
        /** A main-frame load has started (or been asked for) and not finished or failed. */
        val loading: Boolean = false,
        /** Our own loadUrl was called and its onPageStarted has not come: a finish now is the replaced load's, late. */
        val awaitingStart: Boolean = false,
        /** The page that finished last is the coordinator's front door, which moves on to the computer by itself. */
        val onFrontDoor: Boolean = false,
        /** The press waiting for the page, if any. */
        val held: AppTabs.Tab? = null,
    )

    /**
     * Our own loadUrl (a board page, a tapped notification, the reload under the list). The page the person or the
     * app asked for replaces whatever a held press was waiting for, so the held press is dropped: it was for a page
     * that will not arrive.
     */
    fun requested(s: State): State = State(loading = true, awaitingStart = true)

    /** The WebView's onPageStarted for a main frame (ours, or the page's own navigation such as the front door's). */
    fun started(s: State): State = s.copy(loading = true, awaitingStart = false, onFrontDoor = false)

    /**
     * A main frame finished. Before our own newer load has started, it is the replaced load's finish arriving late
     * (Android delivers these; BoardTextSizeScript guards the same way), so nothing changes.
     */
    fun finished(s: State, onFrontDoor: Boolean): State =
        if (s.awaitingStart) s else s.copy(loading = false, onFrontDoor = onFrontDoor)

    /** A main-frame load failed: nothing more is on its way, so a held press runs on what is shown (an error page). */
    fun failed(s: State): State = s.copy(loading = false, awaitingStart = false, onFrontDoor = false)

    /**
     * Whether a press waits: only one that is [owed], while a load is on its way or the front door has yet to move on.
     * A second press while the front door still shows runs at once, so a front door that never moves on (its hand-off
     * failed) never keeps every press waiting.
     */
    fun waits(s: State, owed: Boolean): Boolean = owed && (s.loading || (s.onFrontDoor && s.held == null))

    /** A tab press that reaches the board's door: held (the state to keep) or run now (the tab to run). */
    fun pressed(s: State, tab: AppTabs.Tab, owed: Boolean): Pair<State, AppTabs.Tab?> =
        if (waits(s, owed)) s.copy(held = tab) to null else s.copy(held = null) to tab

    /** Whether [url] is the coordinator's front door (a tapped notification's first hop, PushLogic.frontDoorUrl). */
    fun isFrontDoor(url: String?, coordinatorHost: String): Boolean {
        val host = url?.let { runCatching { java.net.URI(it).host }.getOrNull() } ?: return false
        return host.equals(coordinatorHost, ignoreCase = true)
    }

    sealed class Release {
        /** The held press runs on the page that arrived, as owed (a refusal owes the reload). */
        data class Run(val tab: AppTabs.Tab) : Release()
        /** Another tab was chosen meanwhile, one the door was not run for: the reload under the list is owed instead. */
        object OweReload : Release()
    }

    /** Once nothing is on its way: what to do with the held press, and the state with it gone. null: keep waiting. */
    fun release(s: State, selected: AppTabs.Tab): Pair<State, Release>? {
        val held = s.held ?: return null
        if (s.loading || s.onFrontDoor) return null
        return s.copy(held = null) to (if (held == selected) Release.Run(held) else Release.OweReload)
    }
}
