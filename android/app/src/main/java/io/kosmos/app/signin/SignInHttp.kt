package io.kosmos.app.signin

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * kosmos#8046 native sign-in (slice 2a, Android): the calls to Kosmos+ over HTTP, the Android twin of the iOS
 * SignInClient's post/get. The decisions are SignIn's and NativeSignIn's (both JVM-tested); this file only carries
 * the bodies over the network and parses the JSON answer into the Map SignIn.answer takes.
 *
 * It never follows a redirect (a coordinator redirect is not an answer), sends no cookies (the calls carry what they
 * need in the body or as Bearer), and reports "no answer" as status -1 with no body, which NativeSignIn maps to the
 * unreachable line. Each call suspends and does its network I/O on Dispatchers.IO, and cancelling the caller
 * disconnects the request (kosmos#11731): a call whose screen is gone ends in the cancellation, never in an answer. The
 * key and signing work before a request runs on the caller's dispatcher, so callers still call from Dispatchers.IO.
 *
 * Tested against a local server in SignInHttpTest (Robolectric supplies org.json).
 */
private const val setupEmailPath = "/v1/setup-email"

class SignInHttp(
    private val origin: String,
    private val deviceName: String,
    private val key: () -> SignIn.DeviceKey,
) {
    /**
     * An answer from the coordinator. [status] is -1 when no answer came, and [TIMED_OUT] (-2) when the request was
     * sent but the answer did not come in time (a text enrol may have gone through all the same).
     */
    data class Reply(val status: Int, val body: Map<String, Any?>?)

    suspend fun start(email: String): Reply = guarded {
        post(SignIn.startPath, SignIn.startBody(email = email, deviceID = keyOrFail().id, deviceName = deviceName))
    }

    /** [code] is the emailed code, or a company's pass; [terms] the version agreed for a first company sign-in. */
    suspend fun verify(email: String, code: String, terms: String? = null): Reply = guarded {
        // Signing is the key's work too: a failure there is the key's, never "check your connection".
        val body = try {
            SignIn.verifyBody(email = email, code = code, deviceName = deviceName, key = keyOrFail(), terms = terms)
        } catch (e: KeyFailed) {
            throw e
        } catch (_: Exception) {
            throw KeyFailed()
        }
        post(SignIn.verifyPath, body)
    }

    /** POST /v1/setup-email: the setup steps for the computer, emailed to [email]. Nothing is created on the phone. */
    suspend fun setupEmail(email: String): Reply = guarded { post(setupEmailPath, mapOf("email" to email)) }

    /** POST /v1/signin/second: the second step's code for [challenge]. */
    suspend fun second(challenge: String, code: String): Reply = guarded { post(SignIn.secondPath, SignIn.secondBody(challenge, code)) }

    /**
     * POST /v1/second/enrol with the enrol-only [token]: an authenticator, or texts to [phone]. A text enrol waits
     * longer (SignIn.textSendTimeoutMs), since Kosmos+ answers only after its text provider has.
     */
    suspend fun enrol(token: String, phone: String? = null): Reply = guarded {
        val body = phone?.let { SignIn.enrolBody(it) } ?: SignIn.enrolBody()
        request("POST", SignIn.enrolPath, body, bearer = token, timeoutMs = if (phone != null) SignIn.textSendTimeoutMs else TIMEOUT_MS)
    }

    /** POST /v1/second/confirm with the enrol-only [token]: the new second step's first code. */
    suspend fun confirm(token: String, code: String): Reply = guarded {
        request("POST", SignIn.confirmPath, SignIn.confirmBody(code), bearer = token)
    }

    /** GET /v1/signin/review: only its status, which says whether App Review's password door is open (SignIn.reviewDoorOpen). */
    suspend fun reviewDoor(): Int = guarded { request("GET", SignIn.reviewPath, body = null, bearer = null) }.status

    /** POST /v1/signin/review: the review account's email and password. */
    suspend fun review(email: String, password: String): Reply = guarded {
        post(SignIn.reviewPath, SignIn.reviewBody(email = email, password = password, deviceName = deviceName))
    }

    /** GET /v1/account/me with the session token: the Allow the watch polls. */
    suspend fun me(token: String): Reply = guarded { request("GET", SignIn.mePath, body = null, bearer = token) }

    private suspend fun post(path: String, body: Map<String, Any>): Reply = request("POST", path, body, bearer = null)

    // A key that cannot be made, or any I/O failure, is "no answer", never a crash on the sign-in screen. A cancelled
    // call is neither (kosmos#11731): the error its disconnect causes is not an answer, so the cancellation goes on up.
    private suspend inline fun guarded(block: () -> Reply): Reply = try {
        block()
    } catch (e: Exception) {
        if (e is CancellationException) throw e
        currentCoroutineContext().ensureActive()
        when (e) {
            is KeyFailed -> Reply(KEY_NOT_KEPT, null)
            is java.net.SocketTimeoutException -> Reply(TIMED_OUT, null)
            else -> Reply(-1, null)
        }
    }

    /** This phone's key, or [KeyFailed]: a Keystore failure is its own answer (keyNotKept), not "unreachable". */
    private class KeyFailed : Exception()

    private fun keyOrFail(): SignIn.DeviceKey = try { key() } catch (_: Exception) { throw KeyFailed() }

    private suspend fun request(
        method: String, path: String, body: Map<String, Any>?, bearer: String?, timeoutMs: Int = TIMEOUT_MS,
    ): Reply = withContext(Dispatchers.IO) {
        val bytes = body?.let { JSONObject(it).toString().toByteArray(Charsets.UTF_8) }
        val connection = (URL(origin.trimEnd('/') + path).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            instanceFollowRedirects = false
            connectTimeout = TIMEOUT_MS
            readTimeout = timeoutMs
            useCaches = false
            setRequestProperty("Accept", "application/json")
            if (bearer != null) setRequestProperty("Authorization", "Bearer $bearer")
            // Before connect(): these are refused once connected. A fixed length makes the body non-replayable, so a
            // dropped connection can never send a second code or a second text.
            if (bytes != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setFixedLengthStreamingMode(bytes.size)
            }
        }
        // kosmos#11731: HttpURLConnection blocks and ignores cancellation, so a watcher disconnects it when this call is
        // cancelled. UNDISPATCHED, so the watcher is in place before anything is sent.
        val stop = launch(start = CoroutineStart.UNDISPATCHED) {
            // The one place that disconnects: two threads in HttpURLConnection.disconnect() at once can throw. A throw
            // here would fail the call, so it is caught.
            try { awaitCancellation() } finally { runCatching { connection.disconnect() } }
        }
        try {
            // A connect that times out never sent anything, so it is "no answer" (-1), never TIMED_OUT, which says the
            // request went out and may have been acted on.
            try {
                connection.connect()
            } catch (e: java.net.SocketTimeoutException) {
                throw java.io.IOException("connect timed out", e)
            }
            // A cancel during the connect finds no socket to close, so check here, before the request is sent.
            ensureActive()
            if (bytes != null) {
                connection.outputStream.use { it.write(bytes) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            // At most MAX_BODY bytes are read (round 8 review): a sign-in answer is a few hundred bytes, and a longer
            // one (a proxy's page, or worse) is no body rather than memory the app gives away.
            val read = stream?.use { it.readNBytesCapped(MAX_BODY + 1) } ?: ByteArray(0)
            if (read.size > MAX_BODY) Reply(status, null) else Reply(status, parse(read.toString(Charsets.UTF_8)))
        } finally {
            // withContext waits for the watcher, so its disconnect has run before this call returns.
            stop.cancel()
        }
    }

    private fun parse(text: String): Map<String, Any?>? {
        if (text.isBlank()) return null
        return try {
            toMap(JSONObject(text))
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        const val TIMED_OUT = NativeSignIn.TIMED_OUT
        const val KEY_NOT_KEPT = NativeSignIn.KEY_NOT_KEPT
        private const val TIMEOUT_MS = 15_000
        const val MAX_BODY = 64 * 1024

        private fun java.io.InputStream.readNBytesCapped(n: Int): ByteArray {
            val out = java.io.ByteArrayOutputStream()
            val buf = ByteArray(8192)
            while (out.size() < n) {
                val r = read(buf, 0, minOf(buf.size, n - out.size()))
                if (r < 0) break
                out.write(buf, 0, r)
            }
            return out.toByteArray()
        }

        private fun toMap(obj: JSONObject): Map<String, Any?> =
            obj.keys().asSequence().associateWith { unwrap(obj.get(it)) }

        private fun unwrap(value: Any?): Any? = when (value) {
            null, JSONObject.NULL -> null
            is JSONObject -> toMap(value)
            is JSONArray -> (0 until value.length()).map { unwrap(value.get(it)) }
            else -> value
        }
    }
}
