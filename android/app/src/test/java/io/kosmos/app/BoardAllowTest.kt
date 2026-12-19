package io.kosmos.app

import io.kosmos.app.board.AllowList
import io.kosmos.app.board.Board
import io.kosmos.app.board.Board.AllowState
import io.kosmos.app.board.BoardReply
import io.kosmos.app.board.BoardRequest
import io.kosmos.app.signin.EcdsaSig
import io.kosmos.app.signin.SignIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.yield
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.security.spec.X509EncodedKeySpec

/**
 * kosmos#8046 screen 10: the board logic and the one-at-a-time runner, with the iPhone's vectors (ios/LogicTests
 * main.swift "native board: which Mac", "the Mac's answer", "allow list: one computer at a time").
 */
class BoardAllowTest {

    private val coordinator = "https://login.kosmosplus.com"
    private val host = "login.kosmosplus.com"

    private fun mac(name: String, address: String, lastSeen: Double = 0.0, connected: Boolean = true, refused: Boolean = false) =
        Board.Mac(name, address, usable = true, connected = connected, lastSeen = lastSeen, refusedThisDevice = refused)

    // MARK: which computers

    @Test fun macURLIsOnlyASingleLabelUnderTheRelay() {
        assertEquals("https://studio.kosmosplus.com/", Board.macURL("studio.kosmosplus.com", host))
        assertEquals("case does not matter", "https://studio.kosmosplus.com/", Board.macURL("STUDIO.kosmosplus.com", host))
        assertNull("the coordinator itself is not a computer", Board.macURL("login.kosmosplus.com", host))
        assertNull("another domain", Board.macURL("evil.example.com", host))
        assertNull("a deeper name", Board.macURL("a.b.kosmosplus.com", host))
        assertEquals("the control: the Kelvin sign lowercases to k", "k", "\u212A".lowercase())
        assertNull("a lookalike letter is refused before lowercasing", Board.macURL("\u212Aosmos.kosmosplus.com", host))
    }

    @Test fun parseMacsAsTheIPhone() {
        val macs = Board.parseMacs(mapOf("macs" to listOf(
            mapOf("name" to "Old", "address" to "old.kosmosplus.com", "retired_at" to 1700000000),
            mapOf("name" to "Off", "address" to "off.kosmosplus.com", "remote_off" to true),
            mapOf("name" to "Studio", "address" to "studio.kosmosplus.com", "retired_at" to null),
            mapOf("name" to "", "address" to "laptop.kosmosplus.com"),
            mapOf("name" to "No address"),
        )))!!
        assertEquals("a row with no address is dropped", 4, macs.size)
        assertEquals(listOf(false, false, true, true), macs.map { it.usable })
        assertEquals("an empty name is the address", "laptop.kosmosplus.com", macs[3].name)
        val more = Board.parseMacs(mapOf("macs" to listOf(
            mapOf("address" to "h.kosmosplus.com", "held" to true),
            mapOf("address" to "r.kosmosplus.com", "refused" to true),
            mapOf("address" to "c.kosmosplus.com", "hosted" to true, "this_device" to "denied"),
            mapOf("address" to "u.kosmosplus.com", "updating_until" to 5, "this_device" to "acked"),
        )))!!
        assertEquals(listOf(false, false, true, true), more.map { it.usable })
        assertTrue(more[2].hosted && more[2].refusedThisDevice)
        assertFalse("updating is ranked as not connected", more[3].connected)
        assertTrue(more[3].allowedThisDevice)
        assertNull("not the list", Board.parseMacs(mapOf("error" to "x")))
        assertNull(Board.parseMacs(null))
    }

    @Test fun reachableDropsABadRowNeverAGoodOne() {
        val r = Board.reachableMacs(listOf(mac("Bad", "evil.example.com", 999.0), mac("Good", "good.kosmosplus.com", 1.0)), host)
        assertEquals(listOf("good.kosmosplus.com"), r.map { it.address })
    }

    // MARK: the list

    @Test fun askingOrder() {
        val rows = Board.allowRows(listOf(
            mac("Studio", "studio.kosmosplus.com", 300.0), mac("Mini", "mini.kosmosplus.com", 200.0),
            mac("Attic", "attic.kosmosplus.com", 50.0, connected = false),
        ), remembered = null)
        assertEquals("connected by name, then the offline one", listOf("Mini", "Studio", "Attic"), rows.map { it.name })
        assertEquals(listOf(AllowState.WAITING, AllowState.WAITING, AllowState.OFFLINE), rows.map { it.state })
        val refusedMini = mac("Mini", "mini.kosmosplus.com", refused = true)
        assertEquals("one that refused is asked last, even the one used last", listOf("Studio", "Mini"),
            Board.allowRows(listOf(refusedMini, mac("Studio", "studio.kosmosplus.com")), "mini.kosmosplus.com").map { it.name })
        assertEquals("the one used last first", listOf("Studio", "Mini"),
            Board.allowRows(listOf(mac("Mini", "mini.kosmosplus.com"), mac("Studio", "studio.kosmosplus.com")), "studio.kosmosplus.com").map { it.name })
    }

    @Test fun oneAtATimeAndLateAnswersDropped() {
        var rows = listOf(Board.AllowRow("A", "a", AllowState.WAITING), Board.AllowRow("B", "b", AllowState.WAITING))
        assertEquals(0, Board.nextToAsk(rows))
        rows = Board.settle(rows, "a", AllowState.ASKING)
        assertNull("only one is asked at a time", Board.nextToAsk(rows))
        rows = Board.settle(rows, "a", AllowState.SKIPPED)
        assertEquals(1, Board.nextToAsk(rows))
        assertEquals("a late no for a skipped row is dropped", AllowState.SKIPPED, Board.settle(rows, "a", AllowState.SAID_NO)[0].state)
        assertEquals("a late allow wins", AllowState.ALLOWED, Board.settle(rows, "a", AllowState.ALLOWED)[0].state)
        assertEquals("a no for a row not being asked is dropped", AllowState.WAITING, Board.settle(rows, "b", AllowState.SAID_NO)[1].state)
    }

    @Test fun whichOpensAtTheEnd() {
        val rows = listOf(Board.AllowRow("A", "a", AllowState.ALLOWED), Board.AllowRow("B", "b", AllowState.ALLOWED), Board.AllowRow("C", "c", AllowState.SAID_NO))
        assertEquals("the one used last when it allowed", "b", Board.allowOpens(rows, "b"))
        assertEquals("else the first that did", "a", Board.allowOpens(rows, "c"))
        assertNull(Board.allowOpens(listOf(Board.AllowRow("C", "c", AllowState.SAID_NO)), null))
        assertTrue(Board.allowDone(rows))
        assertFalse(Board.allowDone(rows + Board.AllowRow("D", "d", AllowState.WAITING)))
    }

    @Test fun wordsHaveNoIPhoneAndNoEmDash() {
        val all = AllowState.values().map { Board.allowWord(it) } + listOf(Board.allowTitle, Board.allowLine, Board.allowNoneLine, Board.allowAskingLine("Attic"))
        for (w in all) assertFalse(w, w.contains("iPhone") || w.contains("—"))
        assertEquals("Press Allow on Attic.", Board.allowAskingLine("Attic"))
    }

    // MARK: the gate

    @Test fun theGatesAnswers() {
        fun a(status: Int, body: Map<String, Any?>?, waiting: Boolean = false) = Board.classifySession(status, body, waiting)
        assertEquals(Board.SessionAnswer.Admitted, a(200, null))
        assertEquals(Board.SessionAnswer.Pending("4821"), a(403, mapOf("pending" to true, "code" to "4821")))
        assertEquals(Board.SessionAnswer.Pending(null), a(403, mapOf("pending" to true)))
        assertEquals(Board.SessionAnswer.Denied, a(403, mapOf("denied" to true)))
        assertEquals(Board.SessionAnswer.Retry, a(400, null, waiting = true))
        assertEquals(Board.SessionAnswer.Refused("that link expired"), a(400, mapOf("because" to "that link expired")))
        assertEquals(Board.SessionAnswer.Refused("wrong key"), a(403, mapOf("because" to "wrong key")))
        assertEquals(Board.SessionAnswer.Refused(null), a(502, null))
        assertEquals(Board.SessionAnswer.Resign, a(409, mapOf("retry" to true)))
        assertEquals(Board.SessionAnswer.Refused("no"), a(409, mapOf("because" to "no")))
        assertEquals(Board.SessionAnswer.Busy, a(503, mapOf("retry" to true)))
        assertEquals(Board.SessionAnswer.Held("too many waiting"), a(429, mapOf("because" to "too many waiting")))
        assertEquals(Board.SessionAnswer.Held(null), a(403, mapOf("paused" to true)))
        assertEquals(Board.SessionAnswer.Held("busy"), a(403, mapOf("because" to "busy", "keep" to true)))
    }

    @Test fun handoffAndNonce() {
        assertEquals("t", Board.parseHandoffToken(mapOf("token" to "t")))
        assertNull(Board.parseHandoffToken(mapOf("token" to "")))
        assertTrue(Board.isStepUpRequired(mapOf("code" to "step_up_required")))
        assertFalse(Board.isStepUpRequired(mapOf("code" to "other")))
        assertEquals("n1", Board.parseNonce(mapOf("nonce" to "n1")))
        assertNull(Board.parseNonce(mapOf("nonce" to "")))
    }

    @Test fun theSessionCookieIsTheGatesOwnLine() {
        val line = "__Host-kosmos_tunnel_session=abc123; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000"
        assertEquals(line, Board.sessionCookie(listOf("other=1; Path=/", line)))
        assertEquals("rebuilt: nothing else of the header reaches the WebView",
            "__Host-kosmos_tunnel_session=abc; HttpOnly; Secure; SameSite=Lax; Path=/",
            Board.sessionCookie(listOf("__Host-kosmos_tunnel_session=abc; Domain=evil.example.com; Path=/x")))
        assertNull("a value that is not a plain token", Board.sessionCookie(listOf("__Host-kosmos_tunnel_session=a b\"c; Path=/")))
        assertNull("an ended session is not handed on", Board.sessionCookie(listOf("__Host-kosmos_tunnel_session=; HttpOnly; Secure; Max-Age=0")))
        assertNull("a lookalike name", Board.sessionCookie(listOf("__Host-kosmos_tunnel_session_other=x; Path=/")))
        assertNull(Board.sessionCookie(emptyList()))
    }

    private class SoftKey : SignIn.DeviceKey {
        private val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        override val spki: ByteArray = pair.public.encoded
        override fun sign(message: ByteArray): ByteArray {
            val s = Signature.getInstance("SHA256withECDSA")
            s.initSign(pair.private)
            s.update(message)
            return EcdsaSig.derToRaw(s.sign())
        }
    }

    private fun verifies(spki: ByteArray, raw: ByteArray, text: String): Boolean {
        val v = Signature.getInstance("SHA256withECDSA")
        v.initVerify(KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(spki)))
        v.update(text.toByteArray())
        return v.verify(EcdsaSig.rawToDer(raw))
    }

    @Test fun theProofIsSignedOverTheGatesMessage() {
        val k = SoftKey()
        val p = Board.gateProof("studio.kosmosplus.com", "n1", "hand", k)!!
        assertEquals("n1", p.nonce)
        assertEquals(SignIn.base64url(k.spki), p.key)
        val tokenHash = SignIn.base64url(MessageDigest.getInstance("SHA-256").digest("hand".toByteArray()))
        val sig = SignIn.fromBase64url(p.sig)!!
        assertTrue(verifies(k.spki, sig, "kosmos-gate-v2\nstudio.kosmosplus.com\nn1\n$tokenHash\n${k.id}"))
        assertFalse("CONTROL: not over another computer's", verifies(k.spki, sig, "kosmos-gate-v2\nother.kosmosplus.com\nn1\n$tokenHash\n${k.id}"))
        assertEquals(mapOf("token" to "hand", "nonce" to "n1", "key" to p.key, "sig" to p.sig), Board.sessionBody("hand", p))
        assertEquals(mapOf("token" to "hand"), Board.sessionBody("hand", null))
    }

    // MARK: the runner, against scripted computers

    private class World(var macs: Map<String, Any?>) {
        val sessions = mutableMapOf<String, ArrayDeque<BoardReply>>()
        val knocks = mutableMapOf<String, Int>()
        val requests = mutableListOf<BoardRequest>()
        var handoffStatus = 200
        var handoffBody: Map<String, Any?> = mapOf("token" to "hand")
        fun send(r: BoardRequest): BoardReply {
            requests.add(r)
            val h = r.url.removePrefix("https://").substringBefore('/')
            return when {
                r.url.endsWith("/v1/account/macs") -> BoardReply(200, macs)
                r.url.endsWith("/v1/account/handoff") -> BoardReply(handoffStatus, handoffBody)
                r.url.endsWith("/_kosmos/nonce") -> BoardReply(404, null)
                r.url.endsWith("/_kosmos/session") -> {
                    knocks[h] = (knocks[h] ?: 0) + 1
                    val q = sessions[h] ?: return BoardReply(0, null)
                    if (q.size > 1) q.removeFirst() else q.first()
                }
                else -> BoardReply(0, null)
            }
        }
    }

    private fun macsOf(vararg rows: Map<String, Any?>) = mapOf("macs" to rows.toList())

    private fun list(w: World, cookies: MutableMap<String, String> = mutableMapOf(), remembered: String? = null) =
        AllowList(net = { w.send(it) }, coordinator = coordinator, session = "kst1", key = { null }, remembered = remembered,
            onLetIn = { url, c -> cookies[url] = c }, sleep = { yield() })

    @Test fun asksEachInTurnAndHandsTheCookieOn() = runBlocking {
        val w = World(macsOf(
            mapOf("name" to "Studio", "address" to "studio.kosmosplus.com", "last_seen" to 300),
            mapOf("name" to "Mini", "address" to "mini.kosmosplus.com", "last_seen" to 200),
            mapOf("name" to "Attic", "address" to "attic.kosmosplus.com", "last_seen" to 50, "not_connected" to true),
        ))
        val ok = BoardReply(200, mapOf("ok" to true), listOf("__Host-kosmos_tunnel_session=s1; HttpOnly; Secure; Path=/"))
        w.sessions["mini.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("pending" to true, "code" to "QRRX")), ok))
        w.sessions["studio.kosmosplus.com"] = ArrayDeque(listOf(ok))
        val cookies = mutableMapOf<String, String>()
        val l = list(w, cookies)
        val codes = mutableListOf<String?>()
        val watch = launch { l.state.collect { codes.add(it.code) } }
        l.run()
        watch.cancel()
        assertEquals(listOf("Mini", "Studio", "Attic"), l.state.value.rows.map { it.name })
        assertEquals(listOf(AllowState.ALLOWED, AllowState.ALLOWED, AllowState.OFFLINE), l.state.value.rows.map { it.state })
        assertTrue("Mini's code was shown while it was asked", codes.contains("QRRX"))
        assertNull("no code left once nobody is asked", l.state.value.code)
        assertNull("the offline one is never knocked on", w.knocks["attic.kosmosplus.com"])
        assertEquals(setOf("https://mini.kosmosplus.com/", "https://studio.kosmosplus.com/"), cookies.keys)
        assertTrue(cookies.values.all { it.startsWith("__Host-kosmos_tunnel_session=s1") })
        val handoffs = w.requests.filter { it.url.endsWith("/handoff") }
        assertTrue("every Kosmos+ call carries the sign-in's session", handoffs.all { it.bearer == "kst1" })
        assertTrue("the gate hears Android", w.requests.filter { it.url.endsWith("/_kosmos/session") }.all { it.userAgent!!.contains("Android") })
    }

    @Test fun skipMovesOnAndASaidNoIsKept() = runBlocking {
        val w = World(macsOf(
            mapOf("name" to "Mini", "address" to "mini.kosmosplus.com"),
            mapOf("name" to "Studio", "address" to "studio.kosmosplus.com"),
        ))
        w.sessions["mini.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("pending" to true, "code" to "QRRX"))))
        w.sessions["studio.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("denied" to true))))
        val l = list(w)
        val run = launch { l.run() }
        while (l.state.value.asking != "mini.kosmosplus.com") yield()
        l.skip("mini.kosmosplus.com")
        run.join()
        assertEquals(listOf(AllowState.SKIPPED, AllowState.SAID_NO), l.state.value.rows.map { it.state })
    }

    @Test fun aCloudComputerThatWantsAFreshSignInSaysSo() = runBlocking {
        val w = World(macsOf(
            mapOf("name" to "Cloud", "address" to "cloud.kosmosplus.com", "hosted" to true),
            mapOf("name" to "Mini", "address" to "mini.kosmosplus.com"),
        ))
        w.sessions["cloud.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("because" to "no key"))))
        w.sessions["mini.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val l = list(w)
        l.run()
        val by = l.state.value.rows.associate { it.name to it.state }
        assertEquals("a refusal of a key-less phone on a cloud computer", AllowState.SIGN_IN_AGAIN, by["Cloud"])
        assertEquals("the next is still asked", AllowState.ALLOWED, by["Mini"])
    }

    @Test fun aComputerThatNeverAnswersIsNotAnsweringAfterThreeMisses() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val l = list(w)
        l.run()
        assertEquals(3, w.knocks["a.kosmosplus.com"])
        assertEquals(listOf(AllowState.NOT_ANSWERING, AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun refusedHandoffsAreRenewedThenGiveUp() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("because" to "expired"))))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val l = list(w)
        l.run()
        assertEquals("the first and six fresh ones", 1 + AllowList.FRESH_HANDOFFS, w.knocks["a.kosmosplus.com"])
        assertEquals(AllowState.NOT_ANSWERING, l.state.value.rows[0].state)
    }

    @Test fun oneComputerIsAListOfOneAsOnTheIPhone() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com")))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val l = list(w)
        l.run()
        assertEquals(listOf(AllowState.ALLOWED), l.state.value.rows.map { it.state })
        assertEquals(mapOf("a.kosmosplus.com" to AllowState.ALLOWED), l.againKeeps())
    }

    @Test fun noComputerToAskLeavesTheOneComputerScreen() = runBlocking {
        val l = list(World(macsOf(mapOf("name" to "Bad", "address" to "evil.example.com"))))
        l.run()
        assertTrue(l.state.value.noList)
        assertTrue(l.state.value.rows.isEmpty())
    }

    @Test fun aRefusedListSaysSo() = runBlocking {
        val w = object {
            fun send(r: BoardRequest) = BoardReply(401, null)
        }
        val l = AllowList(net = { w.send(it) }, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        l.run()
        assertTrue(l.state.value.refused)
    }

    @Test fun aSkippedComputerStuckInACallNeverHoldsUpTheNext() = runBlocking {
        // Mini's gate takes its time answering; Skip, pressed on another thread, moves to Studio at once.
        val release = java.util.concurrent.CountDownLatch(1)
        val miniReturned = java.util.concurrent.atomic.AtomicBoolean(false)
        val w = World(macsOf(
            mapOf("name" to "Mini", "address" to "mini.kosmosplus.com"),
            mapOf("name" to "Studio", "address" to "studio.kosmosplus.com"),
        ))
        w.sessions["studio.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.startsWith("https://mini.") && r.url.endsWith("/_kosmos/session")) {
                release.await(5, java.util.concurrent.TimeUnit.SECONDS)
                miniReturned.set(true)
                BoardReply(403, mapOf("pending" to true, "code" to "LATE"))
            } else w.send(r)
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        val run = launch(kotlinx.coroutines.Dispatchers.IO) { l.run() }
        while (l.state.value.asking != "mini.kosmosplus.com") kotlinx.coroutines.delay(5)
        kotlinx.coroutines.delay(50)
        Thread { l.skip("mini.kosmosplus.com") }.apply { start(); join() }
        while (l.state.value.rows.getOrNull(1)?.state != AllowState.ALLOWED) kotlinx.coroutines.delay(5)
        assertFalse("Studio allowed while Mini's call was still open", miniReturned.get())
        assertEquals(AllowState.SKIPPED, l.state.value.rows[0].state)
        release.countDown()
        run.join()
        assertEquals(listOf(AllowState.SKIPPED, AllowState.ALLOWED), l.state.value.rows.map { it.state })
        assertFalse("a skipped computer's late code never shows", l.state.value.code == "LATE")
    }

    @Test fun aLateAllowAfterSkipStillLetsTheBoardIn() = runBlocking {
        // Skip lands while Mini's gate is answering 200: the row reads Allowed, so the board must be let in too.
        val inCall = java.util.concurrent.CountDownLatch(1)
        val release = java.util.concurrent.CountDownLatch(1)
        val w = World(macsOf(mapOf("name" to "Mini", "address" to "mini.kosmosplus.com"), mapOf("name" to "Studio", "address" to "studio.kosmosplus.com")))
        w.sessions["studio.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("denied" to true))))
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.startsWith("https://mini.") && r.url.endsWith("/_kosmos/session")) {
                inCall.countDown()
                release.await(5, java.util.concurrent.TimeUnit.SECONDS)
                BoardReply(200, null, listOf("__Host-kosmos_tunnel_session=late; Path=/"))
            } else w.send(r)
        }
        val cookies = java.util.concurrent.ConcurrentHashMap<String, String>()
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { u, c -> cookies[u] = c }, sleep = { yield() })
        val run = launch(kotlinx.coroutines.Dispatchers.IO) { l.run() }
        while (inCall.count > 0) kotlinx.coroutines.delay(5)
        l.skip("mini.kosmosplus.com")
        release.countDown()
        run.join()
        assertEquals(AllowState.ALLOWED, l.state.value.rows[0].state)
        assertTrue("Allowed on screen means let in", cookies["https://mini.kosmosplus.com/"]?.startsWith("__Host-kosmos_tunnel_session=late") == true)
    }

    @Test fun skipWhileAskingStillSkips() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("pending" to true))))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val l = list(w)
        val run = launch { l.run() }
        while (l.state.value.rows.firstOrNull()?.state != AllowState.ASKING) yield()
        l.skip("a.kosmosplus.com")
        run.join()
        assertEquals(listOf(AllowState.SKIPPED, AllowState.ALLOWED), l.state.value.rows.map { it.state })
        assertTrue("A is not knocked on again after its skip", (w.knocks["a.kosmosplus.com"] ?: 0) <= 1)
    }

    @Test fun anOfflineComputerThatWakesIsAsked() = runBlocking {
        val w = World(macsOf(
            mapOf("name" to "A", "address" to "a.kosmosplus.com"),
            mapOf("name" to "B", "address" to "b.kosmosplus.com", "not_connected" to true),
        ))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(403, mapOf("denied" to true))))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        var reads = 0
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.endsWith("/v1/account/macs") && ++reads == 2) {
                w.macs = macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com"))
            }
            w.send(r)
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        l.run()
        assertEquals(listOf(AllowState.SAID_NO, AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun askAgainKeepsTheAllowedAndAsksTheRest() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val start = listOf(Board.AllowRow("A", "a.kosmosplus.com", AllowState.ALLOWED), Board.AllowRow("B", "b.kosmosplus.com", AllowState.ASKING))
        val l = AllowList(net = { w.send(it) }, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() }, start = start)
        assertEquals("shown at once, none left asking", listOf(AllowState.ALLOWED, AllowState.WAITING), l.state.value.rows.map { it.state })
        l.run(mapOf("a.kosmosplus.com" to AllowState.ALLOWED))
        assertNull("the allowed one is not asked again", w.knocks["a.kosmosplus.com"])
        assertEquals(listOf(AllowState.ALLOWED, AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun busyAndResignCountAsMisses() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(503, mapOf("retry" to true))))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(429, mapOf("because" to "busy"))))
        val l = list(w)
        l.run()
        assertEquals(3, w.knocks["a.kosmosplus.com"])
        assertEquals("held is not answering, asked once", 1, w.knocks["b.kosmosplus.com"])
        assertEquals(listOf(AllowState.NOT_ANSWERING, AllowState.NOT_ANSWERING), l.state.value.rows.map { it.state })
    }

    @Test fun aSignedProofIsSent() = runBlocking {
        val k = SoftKey()
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com")))
        val sent = mutableListOf<Map<String, Any>?>()
        val net = io.kosmos.app.board.BoardNet { r ->
            when {
                r.url.endsWith("/_kosmos/nonce") -> BoardReply(200, mapOf("nonce" to "n1"))
                r.url.endsWith("/_kosmos/session") -> { sent.add(r.body); BoardReply(200, null) }
                else -> w.send(r)
            }
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { k }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        l.run()
        val b = sent.single()!!
        assertEquals("n1", b["nonce"])
        assertEquals(SignIn.base64url(k.spki), b["key"])
        val tokenHash = SignIn.base64url(MessageDigest.getInstance("SHA-256").digest("hand".toByteArray()))
        assertTrue(verifies(k.spki, SignIn.fromBase64url(b["sig"] as String)!!, "kosmos-gate-v2\na.kosmosplus.com\nn1\n$tokenHash\n${k.id}"))
    }

    @Test fun answersSurviveARecreation() {
        val rows = listOf(
            Board.AllowRow("Mini", "mini.kosmosplus.com", AllowState.ALLOWED),
            Board.AllowRow("Stu\tdio", "studio.kosmosplus.com", AllowState.ASKING),
            Board.AllowRow("Attic", "attic.kosmosplus.com", AllowState.SAID_NO),
            Board.AllowRow("Den", "den.kosmosplus.com", AllowState.NOT_ANSWERING),
        )
        val (back, keep) = io.kosmos.app.signin.NativeSignIn.restoreAllowAnswers(io.kosmos.app.signin.NativeSignIn.saveAllowAnswers(rows))
        assertEquals(listOf("Mini", "Stu dio", "Attic", "Den"), back.map { it.name })
        assertEquals("a resumed list keeps allowed and said no, asks the rest",
            mapOf("mini.kosmosplus.com" to AllowState.ALLOWED, "attic.kosmosplus.com" to AllowState.SAID_NO), keep)
        val again = io.kosmos.app.signin.NativeSignIn.saveAllowAnswers(rows, keepOnly = setOf("mini.kosmosplus.com"))
        assertEquals(mapOf("mini.kosmosplus.com" to AllowState.ALLOWED), io.kosmos.app.signin.NativeSignIn.restoreAllowAnswers(again).second)
        assertTrue(io.kosmos.app.signin.NativeSignIn.restoreAllowAnswers("garbage").first.isEmpty())
        assertTrue(io.kosmos.app.signin.NativeSignIn.restoreAllowAnswers("").first.isEmpty())
    }

    @Test fun aSignOutOnAHandoffEndsTheList() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.handoffStatus = 401
        w.handoffBody = mapOf("error" to "signed out")
        val l = list(w)
        l.run()
        assertTrue(l.state.value.refused)
        assertEquals("only the first computer's handoff was tried", 1, w.requests.count { it.url.endsWith("/handoff") })
        assertTrue(w.knocks.isEmpty())
    }

    @Test fun aGateThatGivesNoNonceIsAMissThenNotAnswering() = runBlocking {
        val k = SoftKey()
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com")))
        var nonces = 0
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.endsWith("/_kosmos/nonce")) { nonces++; BoardReply(503, null) } else w.send(r)
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { k }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        l.run()
        assertNull("a nonce miss never posts an unproven session", w.knocks["a.kosmosplus.com"])
        assertEquals(3, nonces)
        assertEquals(listOf(AllowState.NOT_ANSWERING), l.state.value.rows.map { it.state })
    }

    @Test fun failedReadsAreCountedWhileTheListIsReadAgain() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com")))
        w.sessions["a.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        var reads = 0
        val waits = mutableListOf<Long>()
        val failures = mutableListOf<Int>()
        lateinit var l: AllowList
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.endsWith("/v1/account/macs") && ++reads <= 2) BoardReply(502, null) else w.send(r)
        }
        l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { waits.add(it); failures.add(l.state.value.readFailures); yield() })
        l.run()
        assertEquals("waits 15 s, then 30 s", listOf(15_000L, 30_000L), waits.take(2))
        assertEquals("each failed read is counted, so the screen can let the watch go", listOf(1, 2), failures.take(2))
        assertEquals(listOf(AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun anExceptionInOneAskIsNotAnsweringNotACrash() = runBlocking {
        val w = World(macsOf(mapOf("name" to "A", "address" to "a.kosmosplus.com"), mapOf("name" to "B", "address" to "b.kosmosplus.com")))
        w.sessions["b.kosmosplus.com"] = ArrayDeque(listOf(BoardReply(200, null)))
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.startsWith("https://a.") ) throw IllegalStateException("boom") else w.send(r)
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        l.run()
        assertEquals(listOf(AllowState.NOT_ANSWERING, AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun theListHoldsTheAccountWatch() {
        val n = io.kosmos.app.signin.NativeSignIn
        assertTrue("from the moment it runs", n.listHoldsWatch(running = true, rowsShown = false, noList = false, refused = false, readFailures = 0))
        assertTrue(n.listHoldsWatch(true, rowsShown = true, noList = false, refused = false, readFailures = 9))
        assertFalse("not while no list runs", n.listHoldsWatch(false, false, false, false, 0))
        assertFalse("no computer to ask", n.listHoldsWatch(true, false, noList = true, refused = false, readFailures = 0))
        assertFalse("Kosmos+ refused it", n.listHoldsWatch(true, false, false, refused = true, readFailures = 0))
        assertFalse("two failed reads with nothing on screen", n.listHoldsWatch(true, false, false, false, readFailures = 2))
        val s = SignIn.Session("t", SignIn.DeviceStatus.PENDING, null, true)
        val done = io.kosmos.app.signin.NativeSignIn.Outcome(io.kosmos.app.signin.NativeSignIn.Screen.Done(s))
        val denied = io.kosmos.app.signin.NativeSignIn.Outcome(io.kosmos.app.signin.NativeSignIn.Screen.Denied(s))
        val ended = io.kosmos.app.signin.NativeSignIn.Outcome(io.kosmos.app.signin.NativeSignIn.Screen.Email, "ended")
        assertFalse(n.watchApplies(done, held = true))
        assertFalse(n.watchApplies(denied, held = true))
        assertTrue("a sign-out always applies", n.watchApplies(ended, held = true))
        assertTrue(n.watchApplies(done, held = false))
    }

    @Test fun aSkipDuringTheNonceSendsNoSession() = runBlocking {
        val k = SoftKey()
        val inNonce = java.util.concurrent.CountDownLatch(1)
        val release = java.util.concurrent.CountDownLatch(1)
        val sessionsTo = java.util.concurrent.ConcurrentLinkedQueue<String>()
        val w = World(macsOf(mapOf("name" to "Mini", "address" to "mini.kosmosplus.com"), mapOf("name" to "Studio", "address" to "studio.kosmosplus.com")))
        val net = io.kosmos.app.board.BoardNet { r ->
            when {
                r.url.startsWith("https://mini.") && r.url.endsWith("/_kosmos/nonce") -> {
                    inNonce.countDown(); release.await(5, java.util.concurrent.TimeUnit.SECONDS); BoardReply(200, mapOf("nonce" to "n1"))
                }
                r.url.endsWith("/_kosmos/nonce") -> BoardReply(200, mapOf("nonce" to "n2"))
                r.url.endsWith("/_kosmos/session") -> { sessionsTo.add(r.url); BoardReply(200, null) }
                else -> w.send(r)
            }
        }
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { k }, remembered = null,
            onLetIn = { _, _ -> }, sleep = { yield() })
        val run = launch(kotlinx.coroutines.Dispatchers.IO) { l.run() }
        while (inNonce.count > 0) kotlinx.coroutines.delay(5)
        l.skip("mini.kosmosplus.com")
        release.countDown()
        run.join()
        assertEquals("only Studio was knocked on", listOf("https://studio.kosmosplus.com/_kosmos/session"), sessionsTo.toList())
        assertEquals(listOf(AllowState.SKIPPED, AllowState.ALLOWED), l.state.value.rows.map { it.state })
    }

    @Test fun whatAResumeAsksAgain() {
        fun rows(vararg states: AllowState) = states.mapIndexed { i, st -> Board.AllowRow("C$i", "c$i.kosmosplus.com", st) }
        assertTrue("a computer lost while away is asked again",
            AllowList.resumeAfterAway(rows(AllowState.ALLOWED, AllowState.ASKING), rows(AllowState.ALLOWED, AllowState.NOT_ANSWERING)))
        assertFalse("a list that had finished is left alone",
            AllowList.resumeAfterAway(rows(AllowState.ALLOWED, AllowState.OFFLINE), rows(AllowState.ALLOWED, AllowState.OFFLINE)))
        assertFalse("a list still going with nothing lost is left alone",
            AllowList.resumeAfterAway(rows(AllowState.ASKING, AllowState.WAITING), rows(AllowState.ASKING, AllowState.WAITING)))
        assertFalse("one not answering before it went away is not the phone's doing",
            AllowList.resumeAfterAway(rows(AllowState.NOT_ANSWERING, AllowState.ASKING), rows(AllowState.NOT_ANSWERING, AllowState.SAID_NO)))
        assertFalse(AllowList.resumeAfterAway(emptyList(), rows(AllowState.NOT_ANSWERING)))
    }

    @Test fun aRunThatEndedHandsNoCookieOn() = runBlocking {
        val inCall = java.util.concurrent.CountDownLatch(1)
        val release = java.util.concurrent.CountDownLatch(1)
        val returned = java.util.concurrent.CountDownLatch(1)
        val w = World(macsOf(mapOf("name" to "Mini", "address" to "mini.kosmosplus.com")))
        val net = io.kosmos.app.board.BoardNet { r ->
            if (r.url.endsWith("/_kosmos/session")) {
                inCall.countDown()
                release.await(5, java.util.concurrent.TimeUnit.SECONDS)
                returned.countDown()
                BoardReply(200, null, listOf("__Host-kosmos_tunnel_session=gone; Path=/"))
            } else w.send(r)
        }
        val cookies = java.util.concurrent.ConcurrentHashMap<String, String>()
        val l = AllowList(net = net, coordinator = coordinator, session = "kst1", key = { null }, remembered = null,
            onLetIn = { u, c -> cookies[u] = c }, sleep = { yield() })
        val run = launch(kotlinx.coroutines.Dispatchers.IO) { l.run() }
        while (inCall.count > 0) kotlinx.coroutines.delay(5)
        run.cancel()   // the step left while Mini's answer was on its way
        release.countDown()
        returned.await(5, java.util.concurrent.TimeUnit.SECONDS)
        run.join()
        assertTrue("a run that ended never lets the board in", cookies.isEmpty())
    }
}
