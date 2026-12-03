package io.kosmos.app.signin

import java.net.URI
import java.security.MessageDigest

/**
 * kosmos#8046 slice 1 (board client): the native sign-in core, framework-free (no Android types) so a plain
 * JVM test proves it, ported from ios/Kosmos/SignInLogic.swift (Kosmos+'s phone sign-in: POST
 * /v1/signin/start, /v1/signin/verify, /v1/signin/second, and GET /v1/account/me for the Allow).
 *
 * This holds the route paths, the input validation a person's typing is checked against, the request/answer
 * model (Answer / answer(status, body)), the step machine (next), and the device-proof encoding: base64url,
 * the device id, the message a device signs, and the verify body. The signing KEY itself is held behind the
 * DeviceKey interface so the hardware-backed implementation (Android Keystore EC P-256) stays isolated and
 * reviewable on its own; the software key used by the tests is in DeviceKeyCrypto.kt. The proof here is
 * pinned by content to the coordinator's own WebCrypto vector (devkey.rs), the same vector the iOS suite uses.
 */
object SignIn {
    const val startPath = "/v1/signin/start"
    const val verifyPath = "/v1/signin/verify"
    const val secondPath = "/v1/signin/second"
    const val mePath = "/v1/account/me"

    /** How often the Allow is asked about while it is pending: the web sign-in page's own interval. */
    const val allowPollSeconds = 3.0

    /**
     * The coordinator's own test, loosely: something@something.something, with no spaces. The coordinator
     * decides for real; this only keeps an obvious typo from costing a round trip.
     */
    fun looksLikeEmail(raw: String): Boolean {
        val email = raw.trim()
        if (email.any { it.isWhitespace() }) return false
        if (email.count { it == '@' } != 1) return false
        val at = email.indexOf('@')
        val local = email.substring(0, at)
        val domain = email.substring(at + 1)
        if (local.isEmpty()) return false
        val dot = domain.lastIndexOf('.')
        if (dot <= 0) return false            // no dot, or a dot at the domain's start
        return dot < domain.length - 1        // a non-empty TLD after the last dot
    }

    /** A six-digit code, as the web page checks before sending (spaces a person types between groups dropped). */
    fun code(raw: String): String? {
        val digits = raw.filterNot { it.isWhitespace() }
        return if (digits.length == 6 && digits.all { it in '0'..'9' }) digits else null
    }

    // MARK: - The device's proof (kosmos#5422)
    //
    // base64url is hand-rolled, not java.util.Base64: that type is API 26, and this app's minSdk is 24, so on
    // an API 24/25 device java.util.Base64 would not be there. Hand-rolled it is also framework-free, so the
    // plain JVM test runs it, and it is pinned by content to the coordinator's WebCrypto vector. (Android
    // divergence from iOS, which uses Foundation's Data base64, written per #8046.)

    private const val B64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    /** base64url with no padding, the coordinator's written form. */
    fun base64url(data: ByteArray): String {
        val out = StringBuilder((data.size + 2) / 3 * 4)
        var i = 0
        while (i < data.size) {
            val b0 = data[i].toInt() and 0xFF
            val b1 = if (i + 1 < data.size) data[i + 1].toInt() and 0xFF else 0
            val b2 = if (i + 2 < data.size) data[i + 2].toInt() and 0xFF else 0
            val chunk = (b0 shl 16) or (b1 shl 8) or b2
            out.append(B64URL[(chunk shr 18) and 0x3F])
            out.append(B64URL[(chunk shr 12) and 0x3F])
            if (i + 1 < data.size) out.append(B64URL[(chunk shr 6) and 0x3F])
            if (i + 2 < data.size) out.append(B64URL[chunk and 0x3F])
            i += 3
        }
        return out.toString()
    }

    /** Reads base64url back. Tolerant of padding and of the standard `+`/`/` alphabet; null on any other char. */
    fun fromBase64url(text: String): ByteArray? {
        val out = ArrayList<Byte>(text.length * 3 / 4)
        var buffer = 0
        var bits = 0
        for (c in text) {
            if (c == '=') continue
            val v = when (c) {
                in 'A'..'Z' -> c - 'A'
                in 'a'..'z' -> c - 'a' + 26
                in '0'..'9' -> c - '0' + 52
                '-', '+' -> 62
                '_', '/' -> 63
                else -> return null
            }
            buffer = (buffer shl 6) or v
            bits += 6
            if (bits >= 8) {
                bits -= 8
                out.add(((buffer shr bits) and 0xFF).toByte())
            }
        }
        return out.toByteArray()
    }

    /**
     * The coordinator's device id for a public key (devkey.rs derive_id): "k1." and the first 32 characters of
     * the base64url SHA-256 of the key's SPKI DER.
     */
    fun deviceID(spki: ByteArray): String =
        "k1." + base64url(MessageDigest.getInstance("SHA-256").digest(spki)).take(32)

    /** What a device signs (devkey.rs message): one field per line. `email` exactly as the request carries it. */
    fun proofMessage(door: String = "signin", email: String, code: String, deviceID: String): ByteArray =
        "kosmos-device-v1\n$door\n$email\n$code\n$deviceID".toByteArray(Charsets.UTF_8)

    /**
     * A key that can sign the proof: the app's Android Keystore key on a device, a software key in the tests.
     * [spki] is the public key as SPKI DER; [sign] gives ECDSA P-256 SHA-256 as raw r||s (64 bytes), the form
     * the coordinator checks. The concrete implementations live in their own files so the hardware-backed one
     * is isolated: DeviceKeyCrypto.kt (software, used by the tests) and KeystoreDeviceKey.kt (device, a
     * following increment).
     */
    interface DeviceKey {
        val spki: ByteArray
        fun sign(message: ByteArray): ByteArray
        val id: String get() = SignIn.deviceID(spki)
    }

    // MARK: - Request bodies

    fun startBody(email: String, deviceID: String, deviceName: String): Map<String, Any> =
        mapOf("email" to email, "device_id" to deviceID, "device_name" to deviceName)

    /**
     * The verify body, with the proof. The email goes exactly as signed: the coordinator checks the proof over
     * the email as sent, before it normalises it.
     */
    /**
     * [terms]: kosmos#9727, the version agreed on the app's own screen, only for a first company sign-in that makes
     * the account (Kosmos+ spends the company's pass only once the terms are agreed).
     */
    fun verifyBody(email: String, code: String, deviceName: String, key: DeviceKey, terms: String? = null): Map<String, Any> {
        val sig = key.sign(proofMessage(email = email, code = code, deviceID = key.id))
        val body = mutableMapOf<String, Any>(
            "email" to email, "device_id" to key.id, "device_name" to deviceName, "code" to code,
            "device_key" to base64url(key.spki), "device_sig" to base64url(sig)
        )
        if (terms != null) body["accepted_terms"] = terms
        return body
    }

    fun secondBody(challenge: String, code: String): Map<String, Any> =
        mapOf("challenge" to challenge, "code" to code)

    // MARK: - Answers
    //
    // These take the response body as an already-parsed Map (the networking layer parses the JSON; this stays
    // Android-free and JVM-testable), where iOS takes JSONSerialization's `[String: Any]`. That is the one
    // Android divergence here, written per #8046.

    enum class DeviceStatus { PENDING, ACKED, DENIED;
        companion object {
            fun from(raw: String): DeviceStatus? = when (raw) {
                "pending" -> PENDING; "acked" -> ACKED; "denied" -> DENIED; else -> null
            }
        }
    }

    /** What a signed-in answer carries that the screens use. The token is the session the web bridge hands over. */
    data class Session(val token: String, val deviceStatus: DeviceStatus, val matchCode: String?, val hasComputer: Boolean)

    /** One of verify's (or second's) answers. */
    sealed interface Answer {
        data class SignedIn(val session: Session) : Answer
        /** A second step is set up: the email code opened a challenge. [sentTo] is where an SMS went. */
        data class Second(val kind: String, val challenge: String, val sentTo: String?) : Answer
        /** A second step is required and not set up yet. [token] is good only for setting the step up. */
        data class NeedsSetup(val token: String, val sms: Boolean) : Answer
        /** Refused, with the coordinator's own sentence when it sent one. [proofRefused]: the device key was refused. */
        data class Refused(val message: String?, val proofRefused: Boolean) : Answer
        /** Not an answer this screen understands (a newer coordinator): the web sign-in page takes over. */
        data object Unknown : Answer
        /** A first company sign-in makes the account, and its terms are agreed on the sign-in page. */
        data object NeedsTerms : Answer
    }

    fun answer(status: Int, body: Map<String, Any?>?): Answer {
        val b = body ?: emptyMap()
        if (status !in 200..299) {
            val code = b["code"] as? String
            if (code == "terms_required") return Answer.NeedsTerms
            return Answer.Refused(message = refusal(b["error"]), proofRefused = code == "device_proof_refused")
        }
        if (b["enrol"] as? Boolean == true) {
            val token = b["token"] as? String
            return if (token.isNullOrEmpty()) Answer.Unknown else Answer.NeedsSetup(token, sms = b["sms_available"] as? Boolean == true)
        }
        val second = b["second"] as? String
        if (!second.isNullOrEmpty()) {
            val challenge = b["challenge"] as? String
            return if (challenge.isNullOrEmpty()) Answer.Unknown else Answer.Second(second, challenge, cleanMessage(b["sent_to"]))
        }
        val token = b["token"] as? String
        if (token.isNullOrEmpty()) return Answer.Unknown
        val ds = (b["device_status"] as? String)?.let { DeviceStatus.from(it) } ?: DeviceStatus.PENDING
        val match = (b["match_code"] as? String)?.takeIf { it.isNotEmpty() }
        val hasComputer = ((b["addresses"] as? List<*>) ?: emptyList<Any?>()).isNotEmpty()
        return Answer.SignedIn(Session(token, ds, match, hasComputer))
    }

    /** start's answer: whether this address's company signs in through its own provider and requires it. */
    fun companySignInRequired(body: Map<String, Any?>?): Boolean = body?.get("sso_required") as? Boolean == true

    /** The Allow, read from GET /v1/account/me. */
    sealed interface AllowRead {
        data class Status(val deviceStatus: DeviceStatus, val matchCode: String?, val hasComputer: Boolean) : AllowRead
        /** The session itself was refused (signed out everywhere): the watch stops, as the web page's does on a 401. */
        data object Ended : AllowRead
        /** Nothing usable (no answer, a server error): asked again on the next tick. */
        data object Unknown : AllowRead
    }

    fun allowRead(status: Int?, body: Map<String, Any?>?): AllowRead {
        if (status == null) return AllowRead.Unknown
        if (status == 401) return AllowRead.Ended
        if (status !in 200..299) return AllowRead.Unknown
        val s = body?.get("device_status") as? String ?: return AllowRead.Unknown
        val known = DeviceStatus.from(s) ?: return AllowRead.Unknown
        val match = (body["match_code"] as? String)?.takeIf { it.isNotEmpty() }
        val hasComputer = ((body["addresses"] as? List<*>) ?: emptyList<Any?>()).isNotEmpty()
        return AllowRead.Status(known, match, hasComputer)
    }

    // MARK: - The screens' steps (the subset the core produces; display/setup paths add more later)

    sealed interface Step {
        data class Allow(val matchCode: String?, val hasComputer: Boolean) : Step
        /** The Mac said no. [asking] true while Kosmos+ has made a fresh Allow, so the screen still waits. */
        data class Denied(val asking: Boolean) : Step
        data class Setup(val token: String, val sms: Boolean) : Step
        data class Second(val email: String, val kind: String, val challenge: String, val sentTo: String?) : Step
        data class Code(val email: String) : Step
        /** Over to the web sign-in page, with why (one line the screen shows first). */
        data class Web(val reason: String) : Step
        data object Done : Step
    }

    data class Next(val step: Step, val session: Session?, val error: String?)

    /** The step a verify or second answer leads to, and the session to hand over when there is one. */
    fun next(after: Answer, email: String): Next = when (after) {
        is Answer.SignedIn -> when (after.session.deviceStatus) {
            DeviceStatus.ACKED -> Next(Step.Done, after.session, null)
            DeviceStatus.DENIED -> Next(Step.Denied(asking = true), after.session, null)
            DeviceStatus.PENDING -> Next(Step.Allow(after.session.matchCode, after.session.hasComputer), after.session, null)
        }
        is Answer.Second -> Next(Step.Second(email, after.kind, after.challenge, after.sentTo), null, null)
        is Answer.NeedsSetup -> Next(Step.Setup(after.token, after.sms), null, null)
        is Answer.Refused -> if (after.proofRefused) Next(Step.Web(webForKey), null, null)
            else Next(Step.Code(email), null, after.message ?: "That code is not right or has expired.")
        Answer.Unknown -> Next(Step.Web(webForUnknown), null, null)
        Answer.NeedsTerms -> Next(Step.Web(webForTerms), null, null)
    }

    const val webForKey = "This phone could not prove its key to Kosmos+, so this continues on the sign-in page."
    const val webForTerms = "Your company's sign-in will make your Kosmos+ account, and that starts with agreeing to its terms on the sign-in page."
    const val webForUnknown = "Kosmos+ answered in a way this app does not know yet, so this continues on the sign-in page."
    const val webForCompany = "This continues on the Kosmos+ sign-in page, where your company's own sign-in opens."
    const val webForSetup = "Your account needs its second sign-in step set up first. That continues on the sign-in page."

    // MARK: - Message helpers

    /** Kosmos+'s refusal as a sentence on screen: one line (cleanMessage), then a capital and a closing stop. */
    fun refusal(value: Any?): String? = cleanMessage(value)?.let { sentence(it) }

    /** The coordinator's sentence, kept short and on one line; null when it sent none. */
    fun cleanMessage(value: Any?): String? {
        val s = value as? String ?: return null
        val one = s.split("\n", "\r").joinToString(" ").trim()
        if (one.isEmpty()) return null
        return if (one.length > 200) one.substring(0, 200) else one
    }

    /** A capital first letter and a closing stop. */
    fun sentence(s: String): String {
        if (s.isEmpty()) return s
        val capital = s.first().uppercase() + s.substring(1)
        return if (capital.last() in ".!?") capital else "$capital."
    }

    // MARK: - A company's own sign-in (kosmos#7045)
    //
    // On the phone this happens in the system sign-in sheet (Android CredentialManager / a Custom Tab, where
    // iOS uses ASWebAuthenticationSession); that chrome is the UI-side divergence. The logic here is pure: which
    // address is safe to open, and what the return carries. The coordinator is passed as its origin string
    // ("https://host[:port]", no trailing slash, no default port), as location.origin writes it.

    /** Where a company sign-in returns on the coordinator (sso.rs callback): its own /signin, the grant in the fragment. */
    const val returnPath = "/signin"

    /** What a company sign-in's grant starts with (sso.rs GRANT_PREFIX); spent at verify in place of the code. */
    const val grantPrefix = "ksso1_"

    /**
     * start's company sign-in address (`sso_url`) as the page to open, only Kosmos+'s own begin path on the
     * coordinator. Kept byte for byte: rebuilding the query would decode `%2B` in an address like ann+work@ to a
     * `+`, which the server reads as a space. The `/v1/sso/begin?` prefix is what rejects an absolute or `//host`
     * address, so no address anywhere else is ever opened.
     */
    fun companySignInURL(body: Map<String, Any?>?, coordinatorOrigin: String): String? {
        val ssoUrl = body?.get("sso_url") as? String ?: return null
        if (!ssoUrl.startsWith("/v1/sso/begin?") || ssoUrl.contains("#")) return null
        return coordinatorOrigin.trimEnd('/') + ssoUrl
    }

    /** What the sign-in sheet brought back. */
    sealed interface CompanyReturn {
        /** The grant, and the email the provider vouched for (sign in with exactly this one). */
        data class Grant(val grant: String, val email: String) : CompanyReturn
        /** The coordinator's one-word refusal, already in the page's sentence. */
        data class Refused(val message: String) : CompanyReturn
    }

    /**
     * Only Kosmos+'s own /signin on the coordinator (https, exact host/port, the path), the grant in the fragment,
     * a refusal in the query. Null for anything else: nothing is guessed.
     */
    fun companyReturn(url: String, coordinatorOrigin: String): CompanyReturn? {
        val u = try { URI(url) } catch (_: Exception) { return null }
        val co = try { URI(coordinatorOrigin) } catch (_: Exception) { return null }
        if (u.scheme?.lowercase() != "https") return null
        if (!u.host.equals(co.host, ignoreCase = true)) return null
        if (u.port != co.port) return null
        if (u.path != returnPath) return null
        val query = queryPairs(u.rawQuery)
        query["sso_error"]?.let { return CompanyReturn.Refused(companyWords[it] ?: companyWords.getValue("failed")) }
        val fragment = queryPairs(u.rawFragment)
        val grant = fragment["sso_grant"]
        val email = fragment["email"]
        if (grant != null && grant.startsWith(grantPrefix) && email != null && looksLikeEmail(email)) {
            return CompanyReturn.Grant(grant, email)
        }
        return null
    }

    /** The page's sentences for each refusal (signin.html ssoReturn SSO_WORDS), word for word. */
    val companyWords: Map<String, String> = mapOf(
        "cancelled" to "You did not finish signing in with your company's account. Try again, or use your email code.",
        "expired" to "That company sign-in took too long or was already used. Try again.",
        "not_provisioned" to "Your company has not given you access to Kosmos+. Ask the people who run your company's accounts.",
        "not_member" to "Your company's sign-in vouched for this address, but it is not a member of that company in Kosmos+. Sign in with your email code.",
        "wrong_person" to "Your company's sign-in said you are someone else. Sign in again with the account for this address.",
        "unavailable" to "Your company's sign-in is turned off right now. Sign in with your email code.",
        "failed" to "Signing in with your company's account did not work. Try again, or use your email code.",
    )

    // Splits an &-joined key=value string, percent-decoding the VALUE only (the key is left raw), as iOS's
    // removingPercentEncoding does. A pair whose value will not decode is dropped. `+` is left as `+`.
    private fun queryPairs(raw: String?): Map<String, String> {
        val out = HashMap<String, String>()
        for (kv in (raw ?: "").split("&")) {
            if (kv.isEmpty()) continue
            val eq = kv.indexOf('=')
            if (eq < 0) continue
            val value = percentDecode(kv.substring(eq + 1)) ?: continue
            out[kv.substring(0, eq)] = value
        }
        return out
    }

    private fun percentDecode(s: String): String? {
        val bytes = java.io.ByteArrayOutputStream()
        var i = 0
        while (i < s.length) {
            val c = s[i]
            if (c == '%') {
                if (i + 2 >= s.length) return null
                val b = s.substring(i + 1, i + 3).toIntOrNull(16) ?: return null
                bytes.write(b)
                i += 3
            } else {
                for (bb in c.toString().toByteArray(Charsets.UTF_8)) bytes.write(bb.toInt())
                i++
            }
        }
        return bytes.toString("UTF-8")
    }

    // MARK: - Passkey sign-in (kosmos#7050 slice C)
    //
    // Kosmos+'s passkey routes: begin answers a signed challenge, finish checks the assertion and answers a
    // one-time grant spent at verify in place of the code (as a company sign-in's is). With passkeys off both
    // answer 404 and the app offers none. The platform passkey API (Android CredentialManager vs iOS
    // ASAuthorization) is the UI-side divergence; the logic here is pure. The coordinator host is passed in.

    const val passkeyBeginPath = "/v1/signin/passkey/begin"
    const val passkeyFinishPath = "/v1/signin/passkey/finish"
    const val passkeyGrantPrefix = "kpk1_"

    /** What begin offered: the challenge to sign and the relying party it is for. */
    class PasskeyOffer(val challenge: ByteArray, val rpID: String) {
        override fun equals(other: Any?): Boolean =
            other is PasskeyOffer && rpID == other.rpID && challenge.contentEquals(other.challenge)
        override fun hashCode(): Int = 31 * challenge.contentHashCode() + rpID.hashCode()
        override fun toString(): String = "PasskeyOffer(rpID=$rpID, challenge=${base64url(challenge)})"
    }

    /**
     * begin's answer, only when a passkey can work here: a 200 with a challenge, user verification required, and
     * the relying party EXACTLY the coordinator's host (compared case-sensitively — the coordinator checks the
     * origin and the rpId hash against its own spelling, so a different case would have every assertion refused).
     * Anything else: no passkey offered.
     */
    fun passkeyOffer(status: Int, body: Map<String, Any?>?, coordinatorHost: String): PasskeyOffer? {
        if (status != 200) return null
        val b = body ?: return null
        val challenge = (b["challenge"] as? String)?.let { fromBase64url(it) } ?: return null
        if (challenge.isEmpty()) return null
        val rp = b["rp_id"] as? String ?: return null
        if (rp != coordinatorHost) return null
        if (b["user_verification"] as? String != "required") return null
        return PasskeyOffer(challenge, rp)
    }

    /** finish's body: the assertion as the page sends it (base64url), and this phone's device id the grant is bound to. */
    fun passkeyFinishBody(
        credentialID: ByteArray, authenticatorData: ByteArray, clientDataJSON: ByteArray,
        signature: ByteArray, userHandle: ByteArray?, deviceID: String,
    ): Map<String, Any> {
        val body = linkedMapOf<String, Any>(
            "credential_id" to base64url(credentialID),
            "authenticator_data" to base64url(authenticatorData),
            "client_data_json" to base64url(clientDataJSON),
            "signature" to base64url(signature),
            "device_id" to deviceID,
        )
        if (userHandle != null && userHandle.isNotEmpty()) body["user_handle"] = base64url(userHandle)
        return body
    }

    /** What finish said. */
    sealed interface PasskeyFinish {
        /** The grant, and the account's email to spend it with at verify. */
        data class Grant(val grant: String, val email: String) : PasskeyFinish
        /** A sentence to show on the email step. */
        data class Refused(val message: String) : PasskeyFinish
    }

    fun passkeyFinish(status: Int, body: Map<String, Any?>?): PasskeyFinish {
        if (status == 200) {
            val code = body?.get("code") as? String
            val email = body?.get("email") as? String
            if (code != null && code.startsWith(passkeyGrantPrefix) && email != null && looksLikeEmail(email)) {
                return PasskeyFinish.Grant(code, email)
            }
        }
        if (body?.get("code") as? String == "sso_required") return PasskeyFinish.Refused(passkeyWords.company)
        return PasskeyFinish.Refused(refusal(body?.get("error")) ?: passkeyWords.failed)
    }

    /** The page's sentences for passkey sign-in (signin.html), in the app's own words. iOS parity: SignIn.passkeyWords. */
    object passkeyWords {
        const val notUsed = "The passkey was not used. Try again, or use the code we email you."
        const val failed = "That passkey sign-in did not work. Try again, or use the code we email you."
        const val company = "Your company asks you to sign in with its own account. Enter your email and press Send code."
        const val off = "Passkey sign-in is not available right now. Use the code we email you."
    }

    // MARK: - The App Store review door (kosmos#7357)
    //
    // ONE review account signs in with a password and no second step; its session still waits for the review
    // computer's Allow, like any sign-in. The door is closed unless Kosmos+ is in a review window, and closed it
    // answers like a path that does not exist (404); open, it takes POST only, so a GET answers 405. Its answer
    // is verify's, plus the server's own device id, which the phone ignores (the session is the token).

    const val reviewPath = "/v1/signin/review"
    const val reviewRefused = "That email and password do not match."
    const val reviewTooMany = "Too many tries. Wait a minute, then try again."
    const val reviewNoAnswer = "Kosmos+ could not answer. Try again."
    const val reviewClosed = "Password sign-in is not open now. Sign in with a code instead."

    fun reviewBody(email: String, password: String, deviceName: String): Map<String, Any> =
        mapOf("email" to email, "password" to password, "device_name" to deviceName)

    /** What a review sign-in's answer means for the screen. A refusal stays on the password step (no code was sent). */
    sealed interface ReviewAnswer {
        /** The door closed since the link showed (a 404). */
        data object Closed : ReviewAnswer
        data class Refused(val message: String) : ReviewAnswer
        data class Answered(val answer: Answer) : ReviewAnswer
    }

    /** Whether the review door is open, from a GET's status: null when the answer says neither (asked again later). */
    fun reviewDoorOpen(status: Int): Boolean? = when (status) {
        405 -> true
        404 -> false
        else -> null
    }

    /**
     * m733: a review sign-in's session is a device the server made (review-*), never this phone's key, so a key kept
     * by an earlier code sign-in is dropped when one is admitted (it was never proved under it, #7337). Any answer
     * that goes on to a review session counts (a second step or a setup too, should the door ever ask); a refusal, a
     * closed door, or an answer this cannot read keeps the key.
     */
    fun reviewDropsKey(answer: ReviewAnswer): Boolean {
        if (answer !is ReviewAnswer.Answered) return false
        return when (answer.answer) {
            is Answer.SignedIn, is Answer.Second, is Answer.NeedsSetup -> true
            else -> false
        }
    }

    fun reviewAnswer(status: Int, body: Map<String, Any?>?): ReviewAnswer {
        if (status == 404) return ReviewAnswer.Closed
        val a = answer(status, body)
        if (a is Answer.Refused) {
            // A 429 gets this screen's own sentence: the door's 429 is the code-send limiter's, whose words are about
            // codes this person never asked for. Any other refusal is Kosmos+'s own sentence; with none, only a 401
            // says the password is wrong.
            if (status == 429) return ReviewAnswer.Refused(reviewTooMany)
            val m = a.message
            if (m != null) return ReviewAnswer.Refused(sentence(m))
            return ReviewAnswer.Refused(if (status == 401) reviewRefused else reviewNoAnswer)
        }
        return ReviewAnswer.Answered(a)
    }

    // MARK: - Setting up a required second step (kosmos#7046)
    //
    // When a sign-in answers needsSetup, the account must add a second step before it finishes. This app sets up an
    // authenticator (totp); texts (sms) are set up on the web page. Pure logic: the request bodies, what enrol's
    // answer carries, how the secret reads, and which refusal sends the person back to the email.

    const val enrolPath = "/v1/second/enrol"
    const val confirmPath = "/v1/second/confirm"

    /** The default when enrol gives no sentence of its own. */
    private const val enrolFailed = "That did not work. Try again."

    const val setupWords =
        "Your account needs a second sign-in step. Set up an authenticator app now: it shows a new six-digit code every 30 seconds."
    const val webForTexts = "Setting up text messages continues on the sign-in page."

    fun enrolBody(): Map<String, Any> = mapOf("kind" to "totp")
    /** kosmos#8959: texts, with the number as typed. Kosmos+ reads it and says why when it cannot use it. */
    fun enrolBody(phone: String): Map<String, Any> = mapOf("kind" to "sms", "phone" to phone.trim())
    /** Milliseconds to wait for a text enrol: Kosmos+ answers only after its text provider does (up to about 28 s). */
    const val textSendTimeoutMs = 45_000
    /** No answer to "Text me a code": a text may still come, so the line says so before a retry. */
    const val textMayBeComing = "Kosmos+ did not answer in time. A text may still arrive: if it does, tap I got a code."
    /** kosmos#8959: the number screen's line. The sample number has non-breaking spaces. */
    const val phoneWords = "Type your mobile number with its country code, like +1\u00A0214\u00A0555\u00A01234. We text a code to it."

    /** The line under a setup code that Kosmos+ refused without a sentence of its own. */
    fun setupCodeRefused(texted: Boolean): String =
        if (texted) "That code is not right or has expired." else "That code is not what the app shows right now."
    fun confirmBody(code: String): Map<String, Any> = mapOf("code" to code)

    /** enrol's answer for an authenticator: the otpauth link and the secret (kosmos-relay second.rs EnrolResp), or a sentence. */
    sealed interface Enrolled {
        data class Totp(val otpauth: String, val secret: String) : Enrolled
        /** A text was sent; only the masked tail comes back ("your phone" when none). */
        data class Sms(val sentTo: String) : Enrolled
        data class Refused(val message: String) : Enrolled
    }

    /** Only an otpauth://totp/ link with a non-empty secret, for an authenticator (kind totp), is taken. */
    fun enrolled(status: Int, body: Map<String, Any?>?): Enrolled {
        val b = body ?: emptyMap()
        if (status !in 200..299) return Enrolled.Refused(refusal(b["error"]) ?: enrolFailed)
        if (b["kind"] == "sms") return Enrolled.Sms(cleanMessage(b["sent_to"]) ?: "your phone")
        val link = b["otpauth"] as? String
        val secret = b["secret"] as? String
        if (b["kind"] != "totp" || link == null || !link.startsWith("otpauth://totp/") || secret.isNullOrEmpty()) {
            return Enrolled.Refused(enrolFailed)
        }
        return Enrolled.Totp(link, secret)
    }

    /** The secret as a person types it: groups of four. */
    fun grouped(secret: String): String = secret.chunked(4).joinToString(" ")

    /**
     * A refusal no new code can fix: Kosmos+ says to start again (the enrol-only token expired, nothing is being set
     * up any more, the setup is damaged) or the account is gone (second.rs). The person goes back to the email rather
     * than retrying here. A wrong code says neither, and stays.
     */
    fun startsOver(message: String?): Boolean {
        val m = message ?: ""
        return listOf("start again", "sign in again", "no such account", "no longer exists", "being deleted")
            .any { m.contains(it, ignoreCase = true) }
    }

    // MARK: - The second step and hand-over display
    //
    // The words the second-step screen and the web hand-over show. Pure text shaping, no platform: a masked number
    // stays whole on one line, an address wraps only at sensible places, and each hand-over names what happens next.

    private const val NBSP = " "
    private const val ZWSP = "​"

    /**
     * The second step's line, as the web page words it. The authenticator shows "Kosmos" (the issuer in
     * kosmos-relay totp.rs). A masked number stays whole on one line: its ordinary spaces become non-breaking ones.
     */
    fun secondWords(kind: String, sentTo: String?): String {
        val to = sentTo?.replace(" ", NBSP) ?: "your phone"
        return if (kind == "sms") "Type the six-digit code we texted to $to. It is good for ten minutes."
        else "Type the six-digit code your authenticator app shows for Kosmos."
    }

    /**
     * An email address that wraps only after its @ or a dot, never inside a word with an inserted hyphen (an inserted
     * hyphen would read as part of the address). Zero-width spaces give the line those breaks, and strip back out.
     */
    fun wrappable(email: String): String = email.replace("@", "@$ZWSP").replace(".", ".$ZWSP")

    /** The hand-over screen's title: a company sign-in names itself; the others say what happens next. */
    fun webTitle(reason: String): String =
        if (reason == webForCompany) "Your company signs you in" else "Finish signing in on the next page"

    // MARK: - The web view, signed in too (kosmos#7042)
    //
    // The sign-in page keeps its own copy of the session in localStorage (kosmos-relay signin.html restore(), which
    // reads no cookie). The app's store is the source of truth: a document-start script hands the app's session to
    // the page BEFORE the page's restore() reads it, so a dead value left on the page cannot sign the fresh native
    // session out. The token goes in as a JSON string literal, NEVER spliced as text, so a quote in it is data.
    //
    // Android divergence (decided kosmos#8046): iOS verifies this by EXECUTING the script in a JSContext; JDK 21 has
    // no Nashorn and the pure-JVM unit test has no JS engine. The JSON array is hand-rolled (as base64url is, since
    // org.json is not on the unit-test classpath), and the test pins it by string content plus a dedicated escaper
    // assertion that a quote/backslash in the token is carried as data. The live behavioural round-trip (idempotent
    // write, replace-stale, storage-that-throws) is exercised in the WebView integration and the /challenge-loop.

    /** Where the sign-in page keeps its session (kosmos-relay signin.html restore(): localStorage only). */
    const val pageSessionKey = "kosmos_session"

    /**
     * A URL's origin as a browser's location.origin writes it: scheme://host, and :port only when it is not the
     * scheme's default. Lowercased, as browsers give it. Null when the URL has no scheme or host.
     */
    fun pageOrigin(url: String): String? {
        val uri = try { URI(url) } catch (e: Exception) { return null }
        val scheme = uri.scheme?.lowercase() ?: return null
        val host = uri.host?.lowercase() ?: return null
        val defaultPort = when (scheme) { "https" -> 443; "http" -> 80; else -> -1 }
        val port = uri.port
        return if (port != -1 && port != defaultPort) "$scheme://$host:$port" else "$scheme://$host"
    }

    /** A JSON string literal (double-quoted), escaped so any text it holds is carried as data, never as script. */
    private fun jsonString(s: String): String {
        val sb = StringBuilder(s.length + 2)
        sb.append('"')
        for (c in s) {
            when (c) {
                '"' -> sb.append("\\\"")
                '\\' -> sb.append("\\\\")
                '\n' -> sb.append("\\n")
                '\r' -> sb.append("\\r")
                '\t' -> sb.append("\\t")
                '\b' -> sb.append("\\b")
                '\u000C' -> sb.append("\\f")
                // Valid in JSON but line terminators in a JS string literal: escape so the spliced source stays valid.
                ' ' -> sb.append("\\u2028")
                ' ' -> sb.append("\\u2029")
                else -> if (c < ' ') sb.append("\\u%04x".format(c.code)) else sb.append(c)
            }
        }
        sb.append('"')
        return sb.toString()
    }

    /**
     * The document-start script for the main frame: on the sign-in page's own origin it puts the app's session where
     * the page keeps its own (localStorage, pageSessionKey), before the page's restore() reads it. token null (the app
     * holds no session): a value the app dropped (forget) is removed from the page so it cannot hand it back; anything
     * else the page holds is left alone. Null when there is nothing to do. The token is a JSON string, not spliced text.
     */
    fun sessionScript(token: String?, forget: List<String> = emptyList(), origin: String): String? {
        if (token == null && forget.isEmpty()) return null
        val held = if (token != null) jsonString(token) else "null"
        val forgetArray = forget.joinToString(",", "[", "]") { jsonString(it) }
        val array = "[$held,${jsonString(pageSessionKey)},${jsonString(origin)},$forgetArray]"
        return "(function () { var a = $array; if (location.origin !== a[2]) return; try { var v = localStorage.getItem(a[1]); " +
            "if (a[0] !== null) { if (v !== a[0]) localStorage.setItem(a[1], a[0]); } " +
            "else if (v !== null && a[3].indexOf(v) >= 0) localStorage.removeItem(a[1]); } catch (e) {} })();"
    }
}
