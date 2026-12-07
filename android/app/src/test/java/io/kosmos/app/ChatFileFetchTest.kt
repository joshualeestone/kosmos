package io.kosmos.app

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.chat.ChatFileFetch
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * kosmos#8046 slice E1: the network half of opening a chat file (ChatFileFetch.into), against a real HTTP server on
 * this machine, so what the fetch does with a redirect, a sign-in page, a file over the cap and a chat closed
 * mid-read is measured rather than reasoned from the code.
 */
class ChatFileFetchTest {

    @get:Rule val tmp = TemporaryFolder()

    private val lookup = object : ChatFiles.MimeLookup {
        override fun typeFor(ext: String) = mapOf("pdf" to "application/pdf", "html" to "text/html")[ext]
        override fun extFor(type: String) = mapOf("application/pdf" to "pdf")[type]
    }
    private val id = "0123456789abcdef01234567"
    private lateinit var server: HttpServer
    private lateinit var base: String
    private val elsewhereHits = AtomicInteger()
    @Volatile private var acceptEncoding: String? = null
    @Volatile private var cookie: String? = null
    private val stalled = CountDownLatch(1)
    private val release = CountDownLatch(1)

    private fun HttpExchange.send(code: Int, type: String?, body: ByteArray, declared: Boolean = true) {
        type?.let { responseHeaders.add("Content-Type", it) }
        sendResponseHeaders(code, if (!declared) 0 else if (body.isEmpty()) -1 else body.size.toLong())
        responseBody.use { if (body.isNotEmpty()) it.write(body) }
    }

    @Before fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.executor = java.util.concurrent.Executors.newCachedThreadPool()
        server.createContext("/file") { x ->
            acceptEncoding = x.requestHeaders.getFirst("Accept-Encoding"); cookie = x.requestHeaders.getFirst("Cookie")
            x.send(200, "application/pdf", "%PDF-1.7 hello".toByteArray())
        }
        server.createContext("/moved") { x ->
            x.responseHeaders.add("Location", "$base/elsewhere"); x.send(302, null, ByteArray(0))
        }
        server.createContext("/elsewhere") { x -> elsewhereHits.incrementAndGet(); x.send(200, "application/pdf", "other".toByteArray()) }
        server.createContext("/signin") { x -> x.send(200, "text/html; charset=utf-8", "<html>Sign in</html>".toByteArray()) }
        server.createContext("/big") { x -> x.send(200, "application/pdf", ByteArray(2_000)) }
        server.createContext("/bigchunked") { x -> x.send(200, "application/pdf", ByteArray(2_000), declared = false) }
        server.createContext("/stall") { x ->
            x.responseHeaders.add("Content-Type", "application/pdf")
            x.sendResponseHeaders(200, 0)
            runCatching {
                x.responseBody.write(ByteArray(100_000)); x.responseBody.flush()
                stalled.countDown()
                release.await(20, TimeUnit.SECONDS)
            }
            runCatching { x.close() }
        }
        server.start()
        base = "http://127.0.0.1:${server.address.port}"
    }

    @After fun stop() {
        release.countDown()
        server.stop(0)
    }

    private fun dir() = tmp.newFolder("chatfiles")

    private fun fetch(d: File, path: String, current: Boolean = true, cap: Long = ChatFiles.maxFileBytes): File? = runBlocking(Dispatchers.IO) {
        ChatFileFetch.into("$base$path", mapOf("Cookie" to "s=1"), d, id, "Q3.pdf", lookup, stillCurrent = { current }, cap = cap)
    }

    @Test fun theFileIsPlacedAsItsSavedNameAskedForUncompressedWithTheSession() {
        val d = dir()
        val f = fetch(d, "/file")
        assertEquals(File(File(d, id), "Q3.pdf"), f)
        assertEquals("%PDF-1.7 hello", f!!.readText())
        assertEquals(setOf(id), d.list()!!.toSet())
        assertEquals("identity", acceptEncoding)
        assertEquals("s=1", cookie)
    }

    @Test fun aRedirectIsNeverFollowedAndNothingIsKept() {
        val d = dir()
        assertNull(fetch(d, "/moved"))
        assertEquals(0, elsewhereHits.get())
        assertEquals(emptySet<String>(), d.list()!!.toSet())
    }

    @Test fun theSignInPageIsNeverSavedAsTheFile() {
        val d = dir()
        assertNull(fetch(d, "/signin"))
        assertEquals(emptySet<String>(), d.list()!!.toSet())
    }

    @Test fun aFileOverTheCapIsRefusedDeclaredOrNotAndLeavesNothing() {
        val d = dir()
        assertNull(fetch(d, "/big", cap = 1_000))
        assertNull(fetch(d, "/bigchunked", cap = 1_000))
        assertEquals(emptySet<String>(), d.list()!!.toSet())
        assertTrue(fetch(d, "/big", cap = 2_000) != null)   // at the cap it is the file
    }

    @Test fun anAccountChangedBeforePlacingKeepsTheEarlierFileAndLeavesNoStaging() {
        val d = dir()
        val other = File(File(d, "ffffffffffffffffffffffff").apply { mkdirs() }, "kept.pdf").apply { writeText("theirs") }
        assertNull(fetch(d, "/file", current = false))
        assertEquals("theirs", other.readText())
        assertEquals(setOf("ffffffffffffffffffffffff"), d.list()!!.toSet())
    }

    @Test fun aChatClosedMidReadEndsTheFetchAtOnceAndLeavesNoStaging() {
        val d = dir()
        runBlocking {
            val job = async(Dispatchers.IO) {
                ChatFileFetch.into("$base/stall", emptyMap(), d, id, "Q3.pdf", lookup, stillCurrent = { true })
            }
            assertTrue("the server never sent the first part", stalled.await(10, TimeUnit.SECONDS))
            delay(200)   // the fetch is now blocked reading a stalled answer
            val started = System.nanoTime()
            job.cancel()
            try { withTimeout(5_000) { job.await() }; fail("expected the fetch to be cancelled") } catch (_: CancellationException) { }
            val tookMs = (System.nanoTime() - started) / 1_000_000
            // Well under the 60 s read timeout: the disconnect, not the timeout, ended the read.
            assertTrue("took $tookMs ms", tookMs < 5_000)
        }
        assertEquals(emptySet<String>(), d.list()!!.toSet())
    }
}
