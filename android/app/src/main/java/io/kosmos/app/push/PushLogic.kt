package io.kosmos.app.push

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
        /** 401: the session is dead. Nothing to register with until the person signs in again. */
        SESSION_REJECTED,
        /** 403: the account refused this phone. The session stays; do not retry this token. */
        REFUSED,
        /** Anything else, or no answer: try again at the next launch or token refresh. */
        RETRY,
    }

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

    /** "login.kosmosplus.com" to "kosmosplus.com"; null under three labels, so a bad origin refuses every tap. */
    fun relayDomain(coordinatorHost: String): String? {
        val labels = coordinatorHost.split('.')
        if (labels.size < 3 || labels.any { it.isEmpty() }) return null
        return labels.drop(1).joinToString(".")
    }

    private fun isHostLabel(label: String): Boolean =
        label.length in 1..63 && !label.startsWith("-") && !label.endsWith("-") && !label.startsWith("xn--") &&
            label.all { it in 'a'..'z' || it in '0'..'9' || it == '-' }

    /** A Mac's host: one label directly under the relay domain, never the coordinator's own host. Lowercase input. */
    fun isMacHost(host: String, coordinatorHost: String): Boolean {
        if (!host.all { it.code < 128 }) return false
        val coord = coordinatorHost.lowercase()
        val domain = relayDomain(coord) ?: return false
        if (host == coord) return false
        val suffix = ".$domain"
        if (!host.endsWith(suffix)) return false
        return isHostLabel(host.dropLast(suffix.length))
    }

    /**
     * The board page a tap opens: https://<address>/, plus ?tab=detail&agent=<session> when the push names a plain
     * agent session. A push is not trusted input, so anything but a single label under the relay domain gives null
     * and the app opens as it would from the launcher. The same rule runs again when MainActivity reads the intent,
     * because an exported activity can be started by any app with any extras.
     */
    fun boardUrl(address: String?, session: String?, coordinatorHost: String): String? {
        if (address == null || !address.all { it.code < 128 }) return null
        val host = address.lowercase()
        if (!isMacHost(host, coordinatorHost)) return null
        val base = "https://$host/"
        return if (session != null && isAgentSession(session)) "${base}?tab=detail&agent=$session" else base
    }

    /** The words a notification shows. The coordinator sends who and where, never the message (apns.rs payload()). */
    data class Notice(val title: String, val body: String?, val address: String?, val session: String?, val id: String?)

    /** A data message's fields. Null when it carries no title: an empty banner is worse than none. */
    fun notice(data: Map<String, String>): Notice? {
        val title = data["title"]?.trim().orEmpty()
        if (title.isEmpty()) return null
        return Notice(
            title = title.take(200),
            body = data["body"]?.trim()?.takeIf { it.isNotEmpty() }?.take(1000),
            address = data["address"],
            session = data["session"],
            id = data["id"],
        )
    }
}
