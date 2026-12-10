package io.kosmos.app.push

import java.net.HttpURLConnection
import java.net.URL

/**
 * kosmos#8046 native push: tells the coordinator which FCM token belongs to this phone's session, as iOS's
 * PushRegistrar does for its APNs token. The HTTP call is injected so the tests prove the request and every answer
 * without a network; the app passes [httpTransport].
 */
class PushRegistrar(
    private val coordinatorOrigin: String,
    private val packageName: String,
    private val transport: Transport = Transport { url, session, body -> httpTransport(url, session, body) },
) {
    /** POST [body] (JSON) to [url] with the session as a bearer token; the HTTP status, or null for no answer. */
    fun interface Transport {
        fun post(url: String, session: String, body: String): Int?
    }

    /** The session goes only to an https coordinator: a build pointed at a plain address sends nothing (round 8). */
    private val secure = coordinatorOrigin.startsWith("https://")

    /** Register [token] for [session]. A malformed token, or no session, is never sent. */
    fun register(session: String?, token: String): PushLogic.Outcome? {
        if (session.isNullOrEmpty() || !PushLogic.tokenOk(token)) return null
        if (!secure) return null
        val status = transport.post(coordinatorOrigin + PushLogic.REGISTER_PATH, session, PushLogic.registerBody(token, packageName))
        return PushLogic.outcome(status)
    }

    /** Forget [token] for [session], at sign-out, so the phone stops getting this account's notices. */
    fun unregister(session: String?, token: String): PushLogic.Outcome? {
        if (session.isNullOrEmpty() || !PushLogic.tokenOk(token)) return null
        if (!secure) return null
        val status = transport.post(coordinatorOrigin + PushLogic.UNREGISTER_PATH, session, PushLogic.unregisterBody(token))
        return PushLogic.outcome(status)
    }
}

/** The real transport. Never on the main thread: callers run it on a background thread. */
fun httpTransport(url: String, session: String, body: String): Int? = runCatching {
    val c = URL(url).openConnection() as HttpURLConnection
    try {
        c.requestMethod = "POST"
        c.instanceFollowRedirects = false // a redirect never carries the session anywhere; a 3xx is RETRY
        c.connectTimeout = 15_000
        c.readTimeout = 15_000
        c.doOutput = true
        c.setRequestProperty("Content-Type", "application/json")
        c.setRequestProperty("Authorization", "Bearer $session")
        c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
        c.responseCode
    } finally {
        c.disconnect()
    }
}.getOrNull()
