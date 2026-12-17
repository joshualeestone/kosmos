package io.kosmos.app.board

import io.kosmos.app.shell.ShellLoad
import io.kosmos.app.signin.SignIn
import java.security.MessageDigest

/**
 * kosmos#8046 screen 10 (kosmos#9670 on the iPhone): asking each of the account's computers to allow this phone, one at
 * a time. Ported from ios/Kosmos/BoardLogic.swift (the Mac list, the asking order, the gate's answers, the gate proof),
 * so both phones read Kosmos+ and the gate the same way. Pure: bodies arrive already parsed (BoardHttp).
 */
object Board {

    // MARK: the account's computers (GET /v1/account/macs)

    data class Mac(
        val name: String,
        val address: String,
        val usable: Boolean,
        val connected: Boolean = true,
        val lastSeen: Double = 0.0,
        /** Kosmos+ says this computer refused this phone (`this_device` "denied"). */
        val refusedThisDevice: Boolean = false,
        /** Kosmos+ says this computer allowed this phone (`this_device` "acked"). Absent is not a no. */
        val allowedThisDevice: Boolean = false,
        /** A Kosmos cloud machine (`hosted`), opened with a fresh handoff. */
        val hosted: Boolean = false,
    )

    /**
     * `{macs:[{name,address,last_seen,retired_at,remote_off,not_connected,updating_until,held,refused,this_device,hosted}]}`.
     * A retired, held, refused or switched-off computer is listed but not usable; one updating is ranked as not
     * connected. A row with no address is dropped (the iPhone drops it too); an empty name falls back to the address.
     * null: not the list.
     */
    fun parseMacs(body: Map<String, Any?>?): List<Mac>? {
        val rows = body?.get("macs") as? List<*> ?: return null
        return rows.mapNotNull { r ->
            val row = r as? Map<*, *> ?: return@mapNotNull null
            val address = (row["address"] as? String)?.takeIf { it.isNotEmpty() } ?: return@mapNotNull null
            val name = (row["name"] as? String)?.takeIf { it.isNotEmpty() } ?: address
            val off = row["retired_at"] is Number || row["remote_off"] == true || row["held"] == true || row["refused"] == true
            Mac(
                name = name,
                address = address,
                usable = !off,
                connected = row["not_connected"] != true && row["updating_until"] !is Number,
                lastSeen = (row["last_seen"] as? Number)?.toDouble() ?: 0.0,
                refusedThisDevice = row["this_device"] == "denied",
                allowedThisDevice = row["this_device"] == "acked",
                hosted = row["hosted"] == true,
            )
        }
    }

    /** A computer's address as an https origin, only for a single label under the relay domain (as a link may). */
    fun macURL(address: String, coordinatorHost: String): String? {
        if (!address.all { it.code < 128 }) return null   // before lowercasing: U+212A lowercases to an ASCII k
        val host = address.lowercase()
        if (!ShellLoad.isMacHost(host, coordinatorHost)) return null
        return "https://$host/"
    }

    /** Only computers whose address the app may open: one bad row never hides a good one. */
    fun reachableMacs(macs: List<Mac>, coordinatorHost: String): List<Mac> =
        macs.filter { macURL(it.address, coordinatorHost) != null }

    // MARK: the list on screen

    enum class AllowState {
        WAITING, ASKING, ALLOWED, OFFLINE, NOT_ANSWERING, SKIPPED, SAID_NO,
        /** A cloud computer that only a fresh sign-in on this phone can let in (a step-up, or no key it allowed). */
        SIGN_IN_AGAIN;

        val settled: Boolean get() = this != WAITING && this != ASKING
    }

    data class AllowRow(val name: String, val address: String, val state: AllowState)

    /**
     * In asking order: the computer used last first, then connected before offline, then by name (then address). One
     * that refused this phone before is asked last. Offline ones are marked at once and never block.
     */
    fun allowRows(macs: List<Mac>, remembered: String?): List<AllowRow> {
        fun rank(m: Mac) = (if (m.address == remembered) 0 else 4) + (if (m.refusedThisDevice) 8 else 0) + (if (m.connected) 0 else 1)
        return macs.filter { it.usable }
            .sortedWith(compareBy<Mac>({ rank(it) }, { it.name.lowercase() }, { it.address }))
            .map { AllowRow(it.name, it.address, if (it.connected) AllowState.WAITING else AllowState.OFFLINE) }
    }

    /** The row to ask next, or null when one is being asked or every row is settled. */
    fun nextToAsk(rows: List<AllowRow>): Int? {
        if (rows.any { it.state == AllowState.ASKING }) return null
        return rows.indexOfFirst { it.state == AllowState.WAITING }.takeIf { it >= 0 }
    }

    /**
     * A row's answer. Only the row being asked moves (a skip also moves one still waiting); a late answer for a row
     * already settled is dropped, so a slow answer never undoes a Skip. An allow is the exception: a computer that
     * allowed did allow.
     */
    fun settle(rows: List<AllowRow>, address: String, state: AllowState): List<AllowRow> = rows.map { row ->
        if (row.address != address) return@map row
        when (state) {
            AllowState.ASKING -> if (row.state == AllowState.WAITING) row.copy(state = AllowState.ASKING) else row
            AllowState.ALLOWED -> row.copy(state = AllowState.ALLOWED)
            AllowState.SKIPPED -> if (!row.state.settled) row.copy(state = AllowState.SKIPPED) else row
            AllowState.WAITING -> row
            else -> if (row.state == AllowState.ASKING) row.copy(state = state) else row
        }
    }

    fun allowDone(rows: List<AllowRow>): Boolean = rows.all { it.state.settled }

    /** The computer that opens when the list ends: the one used last if it allowed, else the first that did. */
    fun allowOpens(rows: List<AllowRow>, remembered: String?): String? {
        if (remembered != null && rows.any { it.address == remembered && it.state == AllowState.ALLOWED }) return remembered
        return rows.firstOrNull { it.state == AllowState.ALLOWED }?.address
    }

    // The words (the iPhone's, kosmos#9670 comment 7332824265, with "iPhone" read as "phone").
    const val allowTitle = "Allow this phone"
    const val allowLine = "Each computer asks once. Press Allow on it if it shows this code."
    const val allowNoneLine = "None of your computers has allowed this phone yet. You can ask them again later in Settings, Kosmos+."
    fun allowAskingLine(name: String) = "Press Allow on $name."
    fun allowWord(state: AllowState): String = when (state) {
        AllowState.WAITING -> "Waiting"
        AllowState.ASKING -> "Asking now"
        AllowState.ALLOWED -> "Allowed"
        AllowState.OFFLINE -> "Offline, ask later"
        AllowState.NOT_ANSWERING -> "Not answering, ask later"
        AllowState.SKIPPED -> "Skipped"
        AllowState.SAID_NO -> "Said no"
        AllowState.SIGN_IN_AGAIN -> "Sign in again to use it"
    }

    // MARK: Kosmos+'s handoff, then the computer's gate

    fun parseHandoffToken(body: Map<String, Any?>?): String? = (body?.get("token") as? String)?.takeIf { it.isNotEmpty() }

    fun isStepUpRequired(body: Map<String, Any?>?): Boolean = body?.get("code") == "step_up_required"

    fun parseNonce(body: Map<String, Any?>?): String? = (body?.get("nonce") as? String)?.takeIf { it.isNotEmpty() }

    /**
     * The Allow card on the computer names the device from the User-Agent (relay gatev2.rs ua_class): one holding
     * "Android" reads "Android".
     */
    const val gateUserAgent = "Kosmos (Android)"

    /** gateproof::message (relay crates/tunnel/src/gateproof.rs): one field per line, the key's id last. */
    fun gateMessage(host: String, nonce: String, token: String, keyID: String): ByteArray {
        val tokenHash = SignIn.base64url(MessageDigest.getInstance("SHA-256").digest(token.toByteArray(Charsets.UTF_8)))
        return listOf("kosmos-gate-v2", host, nonce, tokenHash, keyID).joinToString("\n").toByteArray(Charsets.UTF_8)
    }

    data class GateProof(val nonce: String, val key: String, val sig: String)

    /** null when the key cannot sign: the session is then sent unproven, as the gate page does. */
    fun gateProof(host: String, nonce: String, token: String, key: SignIn.DeviceKey): GateProof? = try {
        val sig = key.sign(gateMessage(host, nonce, token, key.id))
        GateProof(nonce, SignIn.base64url(key.spki), SignIn.base64url(sig))
    } catch (_: Exception) {
        null
    }

    fun sessionBody(token: String, proof: GateProof?): Map<String, Any> {
        val body = mutableMapOf<String, Any>("token" to token)
        if (proof != null) {
            body["nonce"] = proof.nonce
            body["key"] = proof.key
            body["sig"] = proof.sig
        }
        return body
    }

    sealed class SessionAnswer {
        object Admitted : SessionAnswer()
        data class Pending(val code: String?) : SessionAnswer()
        object Denied : SessionAnswer()
        /** A 400 while waiting: a slow network, asked again. */
        object Retry : SessionAnswer()
        /** 409 retry: a spent nonce, or a cloud computer that has just allowed this key: sign again. */
        object Resign : SessionAnswer()
        /** 503 retry: the gate is too busy now, a miss. */
        object Busy : SessionAnswer()
        /** 403 paused or keep, or a 429: not taking sign-ins now; nothing is wrong with this one. */
        data class Held(val because: String?) : SessionAnswer()
        data class Refused(val because: String?) : SessionAnswer()
    }

    /** The gate page's own rules (relay crates/tunnel/src/gate.html), as BoardLogic.swift classifySession. */
    fun classifySession(status: Int, body: Map<String, Any?>?, waiting: Boolean): SessionAnswer {
        if (status in 200..299) return SessionAnswer.Admitted
        if (status == 403 && body?.get("denied") == true) return SessionAnswer.Denied
        if (status == 403 && body?.get("pending") == true) {
            return SessionAnswer.Pending((body["code"] as? String)?.takeIf { it.isNotEmpty() })
        }
        if (waiting && status == 400) return SessionAnswer.Retry
        if (status == 409 && body?.get("retry") == true) return SessionAnswer.Resign
        if (status == 503 && body?.get("retry") == true) return SessionAnswer.Busy
        if ((status == 403 && (body?.get("paused") == true || body?.get("keep") == true)) || status == 429) {
            return SessionAnswer.Held((body?.get("because") as? String)?.takeIf { it.isNotEmpty() })
        }
        return SessionAnswer.Refused(body?.get("because") as? String)
    }

    /** The gate's session cookie (relay crates/tunnel/src/gate.rs COOKIE_NAME). */
    const val macCookieName = "__Host-kosmos_tunnel_session"

    /**
     * A gate session value the app keeps and sends: ASCII letters, digits, '-', '_' and '.', nothing else. The gate mints
     * 16 random bytes in base64url without padding (gate.rs mint_entry), so its values fit; a value that does not is
     * refused rather than passed into a Cookie header. kosmos#8046 agents sends what this accepts (Agents.macCookie).
     */
    fun isCookieToken(value: String): Boolean =
        value.isNotEmpty() && value.all { it.isLetterOrDigit() && it.code < 128 || it == '-' || it == '_' || it == '.' }

    /**
     * kosmos#10064: the headers every request to a Mac with its gate session carries, for Agents, Rooms and Chat alike:
     * [accept], Sec-Fetch-Site same-origin (so the tunnel passes the board's token on, Agents.fetchSiteHeader), and the
     * session cookie; Content-Type JSON too when [json]. null with no usable session (isCookieToken).
     */
    fun macHeaders(cookie: String?, json: Boolean = false, accept: String = "application/json"): Map<String, String>? {
        val value = cookie?.takeIf { isCookieToken(it) } ?: return null
        val h = linkedMapOf(
            "Accept" to accept,
            Agents.fetchSiteHeader to "same-origin",
            "Cookie" to "$macCookieName=$value",
        )
        if (json) h["Content-Type"] = "application/json"
        return h
    }

    /** A request to [path] on [mac] with [macHeaders]; the Mac's trailing slashes are dropped. null with no session. */
    fun macRequest(
        mac: String, method: String, path: String, cookie: String?,
        body: Map<String, Any>? = null, accept: String = "application/json",
    ): BoardRequest? {
        val headers = macHeaders(cookie, accept = accept) ?: return null
        return BoardRequest(method, mac.trimEnd('/') + "/" + path, body = body, headers = headers)
    }

    /**
     * The gate's session from its Set-Cookie headers, as the one cookie line the WebView takes for that computer, so the
     * board page opens it already let in. Rebuilt with the gate's own attributes (gate.rs set_cookie_for), never the
     * header as sent, so nothing else in it reaches the WebView: the value, then HttpOnly, Secure, SameSite=Lax, Path=/
     * and the gate's Max-Age when it is a number. null when there is none, the value is not a plain token, or the gate
     * ended it (Max-Age=0).
     */
    fun sessionCookie(setCookies: List<String>): String? {
        for (line in setCookies) {
            val parts = line.split(';').map { it.trim() }
            if (!parts[0].startsWith("$macCookieName=")) continue
            val value = parts[0].removePrefix("$macCookieName=")
            if (!isCookieToken(value)) continue
            val maxAge = parts.drop(1).firstOrNull { it.startsWith("Max-Age=", ignoreCase = true) }?.substringAfter('=')?.toLongOrNull()
            if (maxAge != null && maxAge <= 0) continue
            return "$macCookieName=$value; HttpOnly; Secure; SameSite=Lax; Path=/" + (maxAge?.let { "; Max-Age=$it" } ?: "")
        }
        return null
    }
}
