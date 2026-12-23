package io.kosmos.app.push

import io.kosmos.app.shell.ShellLoad
import org.json.JSONObject

/**
 * kosmos#8046 native push (#718, #2854): the decisions behind FCM registration and a tapped notification, kept free
 * of Firebase and of Android UI so the unit tests prove them directly. The iOS twin is ios/Kosmos/PushBridgeLogic.swift;
 * the rules for what a push may open are the same rules, so a payload that iOS refuses Android refuses too.
 */
object PushLogic {
    /** The coordinator routes (kosmos-relay coordinator/src/fcm.rs), beside the APNs pair /v1/push/apns/... */
    const val REGISTER_PATH = "/v1/push/fcm/register"
    const val UNREGISTER_PATH = "/v1/push/fcm/unregister"

    /**
     * An FCM registration token: today about 160 characters of base64url with one colon. Google documents no fixed
     * length, so allow a generous range and only the characters it uses. Anything else is not sent to the coordinator.
     */
    fun tokenOk(token: String): Boolean =
        token.length in 32..4096 && token.all { it.isLetterOrDigit() && it.code < 128 || it == '-' || it == '_' || it == ':' }

    fun registerBody(token: String, packageName: String): String =
        JSONObject().put("token", token).put("package", packageName).toString()

    fun unregisterBody(token: String): String = JSONObject().put("token", token).toString()

    /** What a coordinator answer means for the app, as on iOS (PushBridge.Outcome). */
    enum class Outcome {
        OK,
        /** 401: the session is dead. Only logged for now: forgetting the session waits for the shell's sign-out. */
        SESSION_REJECTED,
        /** 403: the account refused this phone. The session stays; do not retry this token. */
        REFUSED,
        /** Anything else, or no answer: try again at the next launch or token refresh. */
        RETRY,
    }

    /** Whether a start in this process may send the same session's token again (iteration 6 review): only after a
     *  RETRY or no answer. A refused token, or a dead session, is not sent again on every recreation (a text-size
     *  change); the next launch asks again, as REFUSED's doc says. */
    fun sendAgainThisProcess(outcome: Outcome?): Boolean = outcome == null || outcome == Outcome.RETRY

    fun outcome(status: Int?): Outcome = when (status) {
        in 200..299 -> Outcome.OK
        401 -> Outcome.SESSION_REJECTED
        403 -> Outcome.REFUSED
        else -> Outcome.RETRY
    }

    // ---- What a tapped notification opens ----

    /** The board's agent-name characters; width 1 to 64, as iOS (PushBridge.isAgentSession). */
    const val AGENT_SESSION_MAX = 64

    fun isAgentSession(s: String): Boolean {
        if (s.length !in 1..AGENT_SESSION_MAX) return false
        val first = s[0]
        if (!(first in 'a'..'z' || first in '0'..'9')) return false
        return s.all { it in 'a'..'z' || it in '0'..'9' || it == '-' || it == '_' }
    }

    /**
     * The board page a tap opens: https://<address>/, plus ?tab=detail&agent=<session> when the push names a plain
     * agent session. The host rule is the shell's own (ShellLoad.isMacHost), the one that decides which links stay in
     * the app. A push is not trusted input, so anything but a single label under the relay domain gives null
     * and the app opens as it would from the launcher.
     */
    fun boardUrl(address: String?, session: String?, coordinatorHost: String): String? {
        if (address == null || !address.all { it.code < 128 }) return null
        val host = address.lowercase()
        if (!ShellLoad.isMacHost(host, coordinatorHost)) return null
        val base = "https://$host/"
        return if (session != null && isAgentSession(session)) "${base}?tab=detail&agent=$session" else base
    }

    /**
     * What a tap loads: the coordinator's front door, https://<coordinator>/?open=<mac>&agent=<session>, the form
     * sw.js frontDoorUrl gives a web push tap on Android (kosmos#4140). The sign-in page there holds the session; it
     * opens the Mac only when that address is on the signed-in account, with a short-lived handoff token it mints
     * itself, so no credential is put in a URL here and a notice for another account opens nothing. Null when
     * [boardUrl] refuses the address.
     */
    fun frontDoorUrl(address: String?, session: String?, coordinatorHost: String): String? {
        boardUrl(address, session, coordinatorHost) ?: return null
        val host = address!!.lowercase()
        val agent = if (session != null && isAgentSession(session)) "&agent=$session" else ""
        return "https://$coordinatorHost/?open=$host$agent"
    }

    /** At most [max] characters, never splitting an emoji's surrogate pair. */
    private fun String.clip(max: Int): String {
        if (length <= max) return this
        val end = if (Character.isHighSurrogate(this[max - 1])) max - 1 else max
        return substring(0, end)
    }

    /**
     * Whether to offer the notification ask (iOS PushBridgeLogic.offersAsk, kosmos#7222): never at launch or sign-in,
     * where a refusal turned notices off for good, but on the Agents screen once a connected Mac's agents are on it,
     * and only until the person has been asked or said not now. Drawn by AgentsScreen's NotifyAsk (kosmos#10105).
     * kosmos#11787: never in a build that cannot receive push ([pushConfigured] false, FirebasePush.configured): there,
     * turning notifications on would bring nothing. Required, so no caller can leave it out.
     */
    fun offersAsk(granted: Boolean, asked: Boolean, agentsCurrent: Boolean, dismissed: Boolean, pushConfigured: Boolean): Boolean =
        pushConfigured && !granted && !asked && agentsCurrent && !dismissed

    /**
     * Whether this Android version asks the person before a notification shows (POST_NOTIFICATIONS, API 33). Below
     * that, an app's notifications are on from install unless switched off in settings, and there is no box to show.
     */
    fun asksAtRunTime(sdkInt: Int): Boolean = sdkInt >= 33

    /**
     * Whether notices may show: the app's own notification switch is on ([appSwitchOn], Android's
     * areNotificationsEnabled) and, from API 33, the permission is allowed. Below 33 the permission is there from
     * install, but the person can still turn the app's notifications off in settings, and only the switch says so
     * (kosmos#10105).
     */
    fun granted(sdkInt: Int, permissionGranted: Boolean, appSwitchOn: Boolean): Boolean =
        appSwitchOn && (!asksAtRunTime(sdkInt) || permissionGranted)

    /** What Turn on notifications does. */
    enum class Allow { ASK, OPEN_SETTINGS }

    /**
     * Android's box only when it can still grant something: from API 33 with the permission not yet allowed. Below 33
     * there is no box, and with the permission allowed but the switch off a request would come back allowed and change
     * nothing; in both the app's notification settings open (PushNotices.openSettings: its notification page with the
     * switch from API 26, its App info page, one tap from it, on 24-25). It does not read the switch: [tapAllow]
     * does nothing when notices are already on, so it is asked only with them off.
     */
    fun allow(sdkInt: Int, permissionGranted: Boolean): Allow =
        if (asksAtRunTime(sdkInt) && !permissionGranted) Allow.ASK else Allow.OPEN_SETTINGS

    /**
     * What a tap on Turn on notifications does (kosmos#10105). Nothing when notices are already on ([noticesOn]).
     * With no box ([allow] OPEN_SETTINGS) the settings open and the ask is not marked asked: it stays until notices are
     * on or the person says Not now. With a box the ask is marked asked first, so it is offered once (Android's box
     * cannot be shown again after two refusals), then shown; [afterAnswer] unmarks it when the box settled nothing.
     */
    fun tapAllow(
        sdkInt: Int,
        permissionGranted: Boolean,
        noticesOn: Boolean,
        openSettings: () -> Unit,
        markAsked: () -> Unit,
        showBox: () -> Unit,
    ) {
        if (noticesOn) return
        if (allow(sdkInt, permissionGranted) == Allow.OPEN_SETTINGS) {
            openSettings()
            return
        }
        markAsked()
        showBox()
    }

    /**
     * After Android's box (kosmos#10105): when [afterAsk] opens the settings (no box shown, a first box closed
     * unanswered, or allowed with the app's switch still off), the ask is unmarked first, so backing out of them keeps
     * the card, as below 33. Otherwise it stays marked: an answer in the box (Android stops showing it after two
     * refusals), and a box closed unanswered after an earlier refusal, which [afterAsk] reads as an answer.
     */
    fun afterAnswer(result: AfterAsk, unmarkAsked: () -> Unit, openSettings: () -> Unit) {
        if (result != AfterAsk.OPEN_SETTINGS) return
        unmarkAsked()
        openSettings()
    }

    /** How close two taps on Turn on notifications are taken as one (ms). */
    const val REPEAT_TAP_MS = 1000L

    /** Whether a tap at [now] repeats the one at [last] (elapsed-realtime ms; 0 means none yet) and is dropped. */
    fun repeatTap(now: Long, last: Long): Boolean = last != 0L && now - last in 0 until REPEAT_TAP_MS

    /** Which settings page shows the app's notification switch. */
    enum class SettingsPage { APP_NOTIFICATIONS, APP_DETAILS }

    /** The app's notification page exists from API 26 (ACTION_APP_NOTIFICATION_SETTINGS); below it, its App info. */
    fun settingsPage(sdkInt: Int): SettingsPage =
        if (sdkInt >= 26) SettingsPage.APP_NOTIFICATIONS else SettingsPage.APP_DETAILS

    /** What follows Android's answer to the ask's permission request. */
    enum class AfterAsk { DONE, OPEN_SETTINGS }

    /**
     * kosmos#10105: after the request returns, from Android's shouldShowRequestPermissionRationale read just before
     * ([rationaleBefore]) and just after ([rationaleAfter]) it. Android sets it after a first refusal in its box and
     * clears it after a second, so a refusal is an answer when either read is true: true after is a first refusal, and
     * true before means the box could show, so false after is a second refusal in it. Refused with both false means
     * Android showed no box (refused for good earlier, for example through the web app's notifications) or its box was
     * closed unanswered: the person asked to turn notifications on and nothing happened, so the app's notification
     * settings open, where the switch is. Allowed while notices are still off ([noticesOn] false: the app's switch is
     * off) also opens them, since the box changed nothing the person can see.
     */
    fun afterAsk(granted: Boolean, rationaleBefore: Boolean, rationaleAfter: Boolean, noticesOn: Boolean): AfterAsk =
        when {
            granted -> if (noticesOn) AfterAsk.DONE else AfterAsk.OPEN_SETTINGS
            rationaleBefore || rationaleAfter -> AfterAsk.DONE
            else -> AfterAsk.OPEN_SETTINGS
        }

    /**
     * The words a notification shows. The coordinator sends who and where, never the message (apns.rs payload()); [kind]
     * is the board's event kind (engine/phonenotify.js KINDS, fcm.rs puts it in the data), read only by [shows].
     */
    data class Notice(val title: String, val body: String?, val address: String?, val session: String?, val id: String?,
                      val kind: String? = null)

    /** A data message's fields. Null when it carries no title: an empty banner is worse than none. */
    fun notice(data: Map<String, String>): Notice? {
        val title = data["title"]?.trim().orEmpty()
        if (title.isEmpty()) return null
        return Notice(
            title = title.clip(200),
            body = data["body"]?.trim()?.takeIf { it.isNotEmpty() }?.clip(1000),
            address = data["address"],
            session = data["session"],
            id = data["id"],
            kind = data["kind"],
        )
    }

    /**
     * kosmos#8046 slice F: the native chat on screen, by its Mac's host and the agent's session (PushBridge.OpenChat). Set
     * while a chat shows with the app in front ([io.kosmos.app.push.PushNotices.chatOnScreen]), so its own news gets no
     * notification: the person is already reading it.
     */
    data class OpenChat(val host: String, val session: String)

    /**
     * The chat on screen for a poller's Mac ("https://<mac>/") and session; null when the Mac is not an https origin, on
     * purpose: the coordinator addresses only its https relay hosts, so a plain-http board suppresses nothing.
     */
    fun openChat(mac: String, session: String): OpenChat? {
        val u = try { java.net.URI(mac) } catch (_: Exception) { return null }
        if (u.scheme?.lowercase() != "https") return null
        val host = u.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
        return OpenChat(host, session)
    }

    /** What the chat sets while it shows: its own [OpenChat] with the app in front, nothing otherwise. */
    fun onScreen(mac: String, session: String, foreground: Boolean): OpenChat? =
        if (foreground) openChat(mac, session) else null

    /** What is left once a chat that set [mine] goes: cleared only if it is still [mine], so a chat opened since keeps its own. */
    fun afterClose(current: OpenChat?, mine: OpenChat?): OpenChat? = if (mine != null && current == mine) null else current

    /**
     * Whether [notice] is drawn (PushBridge.showsBanner): every notice except the chat on screen's own reply or needs-you,
     * from its own Mac. Anything else still shows: another agent, the same agent on another Mac, a room post, a ready.
     * A notice with no kind (an older coordinator) shows, as on the iPhone.
     */
    fun shows(notice: Notice, open: OpenChat?): Boolean {
        open ?: return true
        if (notice.kind != "replied" && notice.kind != "needs_you") return true
        return notice.session != open.session || notice.address?.lowercase() != open.host
    }
}
