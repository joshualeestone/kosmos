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
        /** The load on its way is our own reload under the list: a press made before it lands owes the move too. */
        val reloading: Boolean = false,
        /** The page that finished last is the one our own reload brought (the board's Projects page). */
        val reloaded: Boolean = false,
    )

    /**
     * Our own loadUrl (a board page, a tapped notification, the reload under the list, the error pane's Retry). The page
     * asked for replaces whatever a held press was waiting for, so the held press is dropped: it was for a page that
     * will not arrive. What it owed stays as the press left it: the reload under the list if the press was made while
     * the page was on its way (paid when a list covers), nothing if it was made during our own reload (the page now
     * asked for is the one meant to be shown). [reload]: this load is the reload under the list.
     */
    fun requested(reload: Boolean = false): State = State(loading = true, awaitingStart = true, reloading = reload)

    /** The WebView's onPageStarted for a main frame (ours, or the page's own navigation such as the front door's). */
    fun started(s: State): State = s.copy(loading = true, awaitingStart = false, onFrontDoor = false, reloaded = false)

    /**
     * A main frame finished. Before our own newer load has started, it is the replaced load's finish arriving late
     * (Android delivers these; BoardTextSizeScript guards the same way), so nothing changes.
     */
    fun finished(s: State, onFrontDoor: Boolean, failed: Boolean = false): State =
        if (s.awaitingStart) s
        // A failed page never moves on by itself, front door or not (Android sends onPageFinished after the error).
        else s.copy(loading = false, onFrontDoor = onFrontDoor && !failed, reloading = false, reloaded = s.reloading && !failed)

    /** A main-frame load failed: nothing more is on its way, so a held press runs on what is shown (an error page). */
    fun failed(s: State): State = s.copy(loading = false, awaitingStart = false, onFrontDoor = false, reloading = false)

    /**
     * Whether a press waits: only one that is [owed], while a load is on its way or the front door has yet to move on.
     * Pressing the held tab again runs it at once (and holds it still, see [pressed]), so a load that hangs, or a front
     * door whose hand-off never comes, never keeps a tab from opening: the person's second press is the timeout. A
     * different tab replaces the held one.
     */
    fun waits(s: State, tab: AppTabs.Tab, owed: Boolean): Boolean =
        owed && (s.loading || s.onFrontDoor) && s.held != tab

    /**
     * Whether a press owes the move off a page opened from Projects: the reload under the list is owed, a Projects
     * board page was over the tab ([wasOver]), a press is already held, or our own reload is on its way (the press
     * would otherwise run on the page that reload replaces).
     */
    fun owed(s: State, reloadOwed: Boolean, wasOver: Boolean): Boolean = reloadOwed || wasOver || s.held != null || s.reloading

    /** What a press does: the state to keep, the tab to run now (null: held), and whether the reload is owed now. */
    data class Press(val state: State, val runNow: AppTabs.Tab?, val oweReload: Boolean)

    /**
     * A tab press that reaches the board's door. An owed press made while the page is still on its way always owes the
     * reload under the list, whether it waits or runs: run now (the held tab pressed again), the door answers on the
     * page being replaced, and its answer says nothing about the page arriving; held, the page may never arrive (a
     * front door that opens nothing, a load that hangs). On Projects, once its list is read, the list covers the
     * WebView at once, so the reload runs at once and replaces whatever was on its way (dropping the held press,
     * [requested]); on a tab with no list over the WebView the held press still runs on the page that arrives, and the
     * reload waits for a list to cover.
     */
    fun pressed(s: State, tab: AppTabs.Tab, owed: Boolean): Press {
        // While our own reload (to the board's Projects page) is on its way, that reload is the one owed: owing another
        // would only restart it. A press held for it runs on the Projects page it brings, and owes again if refused.
        val onItsWay = owed && (s.loading || s.onFrontDoor) && !s.reloading
        if (waits(s, tab, owed)) return Press(s.copy(held = tab), null, onItsWay)
        // The held tab pressed again runs at once, and stays held while the page is still on its way, so it runs once
        // more on the page that arrives: run now, the door answered on the page being replaced.
        val stillComing = owed && (s.loading || s.onFrontDoor)
        return Press(s.copy(held = if (stillComing) tab else null), tab, onItsWay)
    }

    /**
     * Whether [url] is the coordinator's front door (a tapped notification's first hop, PushLogic.frontDoorUrl): the
     * coordinator's host with an `open` parameter. Its other pages (the sign-in step, an offline page) do not move on
     * by themselves, so they are not counted.
     */
    fun isFrontDoor(url: String?, coordinatorHost: String): Boolean {
        val uri = url?.let { runCatching { java.net.URI(it) }.getOrNull() } ?: return false
        if (!uri.host.equals(coordinatorHost, ignoreCase = true)) return false
        return uri.rawQuery?.split('&')?.any { it.substringBefore('=') == "open" } == true
    }

    /**
     * A press that does not reach the board's door (a tab with none, such as Agents, or one stopped before it): a held
     * press is dropped, since its tab is no longer the one the person is on, and the reload under the list is owed in
     * its place ([Press.oweReload]), paid when a list covers. Not during our own reload, which is that reload already.
     * Pressing the held tab again later is then a fresh press, never the "second press" that runs at once.
     */
    fun passedBy(s: State): Press = Press(s.copy(held = null), null, s.held != null && !s.reloading)

    /** A released press's retry may still act: its tab is still selected and no newer page or press came since. */
    fun stillMine(s: State, selected: AppTabs.Tab, tab: AppTabs.Tab): Boolean =
        selected == tab && !s.loading && !s.onFrontDoor && s.held == null

    /**
     * A released press whose retries stopped because a page began loading by itself (a redirect, the board's own
     * navigation: no page we asked for, which would have cancelled them) is held again for that page, if its tab is
     * still selected and nothing newer is held. Otherwise null: the person moved on.
     */
    fun reheld(s: State, selected: AppTabs.Tab, tab: AppTabs.Tab): State? =
        if (selected == tab && (s.loading || s.onFrontDoor) && s.held == null) s.copy(held = tab) else null

    /** How many times a released press asks the board's door, and the pause between tries (three pauses, 750 ms; a
     *  call left unanswered for [doorAnswerMs] ends the asking): see [afterHeldRun]. */
    const val doorTries = 4
    const val doorRetryMs = 250L
    /** How long a door call may go unanswered (the WebView drops the callback when the page navigates). */
    const val doorAnswerMs = 1000L

    enum class HeldRun { PAID, RETRY, OWED, REHOLD, DROP }

    /**
     * A released press's door answer. The board sets its door up in its top-level script, so "no door" at the finish
     * is most often a page that never has one (the sign-in step, an error page); it is asked again, up to [doorTries]
     * times, for a board that is late. "opened" moved the board off the page that
     * arrived, so the reload owed at the press is paid; a refusal (the board not ready: its tabs inert or a room's
     * back showing), an unreadable or unanswered call, or still no door leaves it owed. An unanswered call is never
     * sent again (it stays queued in the page and may still run), so a slow board gets one press, not several.
     */
    fun afterHeldRun(answer: AppTabs.DoorAnswer, attempt: Int): HeldRun = when {
        answer == AppTabs.DoorAnswer.OPENED -> HeldRun.PAID
        answer == AppTabs.DoorAnswer.NO_DOOR && attempt < doorTries - 1 -> HeldRun.RETRY
        else -> HeldRun.OWED
    }

    /**
     * A released press's door call came back ([answer]; null: unanswered in time). The order matters: an "opened" is
     * the board having moved, so it pays the reload even if a page started loading as the door ran (the door's own
     * click navigating), as long as the person is still on that tab with no newer press. Otherwise a person who moved
     * on drops it ([DROP]), and a page that moved on by itself holds the press again for it ([REHOLD], [reheld]). An
     * unanswered call with nothing on its way is never sent again (it stays queued in the page), so the reload stays
     * owed rather than the door pressed twice when the board wakes.
     */
    fun afterAnswer(s: State, selected: AppTabs.Tab, tab: AppTabs.Tab, answer: AppTabs.DoorAnswer?, attempt: Int): HeldRun {
        if (answer == AppTabs.DoorAnswer.OPENED && selected == tab && s.held == null) return HeldRun.PAID
        if (!stillMine(s, selected, tab)) return if (reheld(s, selected, tab) != null) HeldRun.REHOLD else HeldRun.DROP
        return afterHeldRun(answer ?: AppTabs.DoorAnswer.ABSENT, attempt)
    }

    sealed class Release {
        /**
         * The held press runs on the page that arrived. A refusal owes the reload under the list ([owesOnRefusal]),
         * unless that page is the one our own reload brought: reloading it again would bring the same page.
         */
        data class Run(val tab: AppTabs.Tab, val owesOnRefusal: Boolean = true) : Release()
        /** Another tab was chosen meanwhile, one the door was not run for: the reload under the list is owed instead. */
        object OweReload : Release()
    }

    /** Once nothing is on its way: what to do with the held press, and the state with it gone. null: keep waiting. */
    fun release(s: State, selected: AppTabs.Tab): Pair<State, Release>? {
        val held = s.held ?: return null
        if (s.loading || s.onFrontDoor) return null
        return s.copy(held = null) to (if (held == selected) Release.Run(held, owesOnRefusal = !s.reloaded) else Release.OweReload)
    }
}
