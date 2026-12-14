package io.kosmos.app.board

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * kosmos#8046 screen 10: one request to Kosmos+ or to a computer's gate, and its answer. The runner (AllowList) talks
 * only to [BoardNet], so the JVM tests script every answer; [UrlBoardNet] is the real one.
 */
data class BoardRequest(
    val method: String,
    val url: String,
    val body: Map<String, Any>? = null,
    val bearer: String? = null,
    val userAgent: String? = null,
    val timeoutMs: Int = 15_000,
    /** Extra headers, set after the defaults so they win (kosmos#8046 agents: the Mac's Cookie, Sec-Fetch-Site, Accept). */
    val headers: Map<String, String> = emptyMap(),
)

/**
 * [status] 0 when no answer came. [setCookies] are the answer's Set-Cookie lines (the gate's session). [contentType] is
 * the answer's Content-Type, which tells the gate's HTML sign-in page from the board's JSON (Agents.sessionEnded).
 */
data class BoardReply(
    val status: Int,
    val body: Map<String, Any?>?,
    val setCookies: List<String> = emptyList(),
    val contentType: String? = null,
    /** kosmos#8046 chat: the answer's ETag, named back in If-None-Match so an unchanged conversation answers 304. */
    val etag: String? = null,
)

/** kosmos#8046 agents: an answer read as bytes (an agent's picture). [status] 0 when no answer came; [oversize] when the
 *  answer was over the size cap, so [bytes] is null. */
class BoardBytes(val status: Int, val contentType: String?, val bytes: ByteArray?, val oversize: Boolean = false)

fun interface BoardNet {
    /** Blocking: call it from Dispatchers.IO. */
    fun send(request: BoardRequest): BoardReply
}

/** The requests, as BoardLogic.swift builds them. */
object BoardRequests {
    fun macs(coordinator: String, session: String) =
        BoardRequest("GET", coordinator.trimEnd('/') + "/v1/account/macs", bearer = session)

    /** `fresh` for a Kosmos cloud machine (kosmos#4903): its gate lets a recent sign-in in with no Allow. */
    fun handoff(coordinator: String, session: String, address: String, fresh: Boolean): BoardRequest {
        val body = mutableMapOf<String, Any>("address" to address)
        if (fresh) body["fresh"] = true
        return BoardRequest("POST", coordinator.trimEnd('/') + "/v1/account/handoff", body = body, bearer = session)
    }

    /** Three tries before "not answering", so each waits 8 s (about 30 s in all), as the iPhone. */
    fun nonce(mac: String) =
        BoardRequest("GET", mac.trimEnd('/') + "/_kosmos/nonce", userAgent = Board.gateUserAgent, timeoutMs = 8_000)

    /** No Origin header: the gate's cross-site guard refuses only a foreign one. */
    fun session(mac: String, token: String, proof: Board.GateProof?) =
        BoardRequest(
            "POST", mac.trimEnd('/') + "/_kosmos/session",
            body = Board.sessionBody(token, proof), userAgent = Board.gateUserAgent, timeoutMs = 8_000,
        )
}

/**
 * HttpURLConnection, never following a redirect and sending no cookies (Android sets no default CookieHandler, so the
 * gate's Set-Cookie comes back as a header and is handed on only where AllowList puts it). Device-only, as SignInHttp.
 */
class UrlBoardNet : BoardNet {
    companion object {
        /** The cap on an answer's body: [send]'s (for every caller) and [fetchBytes]' default for a picture. */
        const val maxBodyBytes = 5 * 1024 * 1024
    }

    override fun send(request: BoardRequest): BoardReply {
        val bytes = request.body?.let { JSONObject(it).toString().toByteArray(Charsets.UTF_8) }
        return try {
            val c = (URL(request.url).openConnection() as HttpURLConnection).apply {
                requestMethod = request.method
                instanceFollowRedirects = false
                connectTimeout = request.timeoutMs
                readTimeout = request.timeoutMs
                useCaches = false
                setRequestProperty("Accept", "application/json")
                request.bearer?.let { setRequestProperty("Authorization", "Bearer $it") }
                request.userAgent?.let { setRequestProperty("User-Agent", it) }
                request.headers.forEach { (k, v) -> setRequestProperty(k, v) }
                if (bytes != null) {
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json")
                    setFixedLengthStreamingMode(bytes.size)
                }
            }
            try {
                if (bytes != null) c.outputStream.use { it.write(bytes) }
                val status = c.responseCode
                val stream = if (status in 200..299) c.inputStream else c.errorStream
                // Over the cap: a failed read (no answer), never a part-read body.
                if (c.contentLengthLong > maxBodyBytes) return BoardReply(0, null)
                val answer = stream?.use { readCapped(it, maxBodyBytes) ?: return BoardReply(0, null) }
                val text = answer?.toString(Charsets.UTF_8).orEmpty()
                val cookies = c.headerFields.entries
                    .filter { it.key?.equals("Set-Cookie", ignoreCase = true) == true }
                    .flatMap { it.value }
                BoardReply(status, parse(text), cookies, c.contentType, c.getHeaderField("ETag"))
            } finally {
                c.disconnect()
            }
        } catch (e: java.net.HttpRetryException) {
            // A 401 (or a redirect) to a streamed POST is thrown, not returned: it is still the server's answer (a
            // sign-out on a handoff), never "no answer".
            BoardReply(e.responseCode(), null)
        } catch (e: java.io.IOException) {
            BoardReply(thrownStatus(e), null)
        } catch (_: Exception) {
            BoardReply(0, null)
        }
    }


    /** [input] read whole, or null once it runs past [maxBytes] (the rest is not read). */
    internal fun readCapped(input: java.io.InputStream, maxBytes: Int): ByteArray? {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(16 * 1024)
        var total = 0
        while (true) {
            val n = input.read(buf)
            if (n < 0) break
            total += n
            if (total > maxBytes) return null
            out.write(buf, 0, n)
        }
        return out.toByteArray()
    }

    /**
     * A 401 with no WWW-Authenticate is thrown on some Android versions ("No authentication challenges found"): still a
     * 401 (a sign-out on Kosmos+, an older gate's refusal), never "no answer" (0). Shared by [send] and [fetchBytes].
     */
    internal fun thrownStatus(e: java.io.IOException): Int =
        if (e.message?.contains("authentication challenge", ignoreCase = true) == true) 401 else 0

    /**
     * kosmos#8046 agents: a GET whose answer is kept as bytes (an agent's picture, at most [maxBytes]), never following a
     * redirect. Device-only, as [send].
     */
    fun fetchBytes(request: BoardRequest, maxBytes: Int = maxBodyBytes): BoardBytes = try {
        val c = (URL(request.url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            instanceFollowRedirects = false
            connectTimeout = request.timeoutMs
            readTimeout = request.timeoutMs
            useCaches = false
            request.headers.forEach { (k, v) -> setRequestProperty(k, v) }
        }
        try {
            val status = c.responseCode
            // Over the cap by its own Content-Length: not read at all (as Agents.pictureAfter settles it, not retried).
            if (status in 200..299 && c.contentLengthLong > maxBytes) BoardBytes(status, c.contentType, null, oversize = true)
            else {
                var over = false
                val data = if (status in 200..299) c.inputStream?.use { input ->
                    readCapped(input, maxBytes).also { if (it == null) over = true }
                } else null
                BoardBytes(status, c.contentType, data, oversize = over)
            }
        } finally {
            c.disconnect()
        }
    } catch (e: java.io.IOException) {
        BoardBytes(thrownStatus(e), null, null)
    } catch (_: Exception) {
        BoardBytes(0, null, null)
    }

    private fun parse(text: String): Map<String, Any?>? = BoardJson.parse(text)
}

/** A JSON object's text as the map the board logic reads (nested objects as maps, arrays as lists, null as null); null
 *  when it is not a JSON object. Shared with the tests, so they read bodies as the app does (org.json's number types). */
object BoardJson {
    fun parse(text: String): Map<String, Any?>? {
        if (text.isBlank()) return null
        return try {
            toMap(JSONObject(text))
        } catch (_: Exception) {
            null
        }
    }

    private fun toMap(obj: JSONObject): Map<String, Any?> = obj.keys().asSequence().associateWith { unwrap(obj.get(it)) }

    private fun unwrap(value: Any?): Any? = when (value) {
        null, JSONObject.NULL -> null
        is JSONObject -> toMap(value)
        is JSONArray -> (0 until value.length()).map { unwrap(value.get(it)) }
        else -> value
    }
}
