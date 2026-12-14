package io.kosmos.app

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
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * kosmos#8046 slice E1: the network half of opening a chat file (ChatFileFetch.into), against a real HTTP server on
 * this machine (a few lines over a ServerSocket: the JDK's own server is not on an Android test's classpath), so what the fetch does with a redirect, a sign-in page, a file over the cap and a chat closed
 * mid-read is measured rather than reasoned from the code.
 */
class ChatFileFetchTest {

    @get:Rule val tmp = TemporaryFolder()

    private val lookup = object : ChatFiles.MimeLookup {
        override fun typeFor(ext: String) = mapOf("pdf" to "application/pdf", "html" to "text/html")[ext]
        override fun extFor(type: String) = mapOf("application/pdf" to "pdf")[type]
    }
    private val id = "0123456789abcdef01234567"
    private lateinit var server: ServerSocket
    private lateinit var base: String
    private val elsewhereHits = AtomicInteger()
    @Volatile private var acceptEncoding: String? = null
    @Volatile private var cookie: String? = null
    private val stalled = CountDownLatch(1)
    private val release = CountDownLatch(1)

    /** One answer: status line, headers, then the body. [declared] false sends no length and closes to end it. */
    /** As the board's file route answers: a download (Content-Disposition: attachment) unless [download] is false. */
    private fun OutputStream.answer(code: Int, type: String?, body: ByteArray, declared: Boolean = true, extra: String = "",
                                    download: Boolean = true) {
        val head = StringBuilder("HTTP/1.1 $code X\r\n")
        if (download) head.append("Content-Disposition: attachment; filename*=UTF-8''Q3.pdf\r\n")
        type?.let { head.append("Content-Type: $it\r\n") }
        if (declared) head.append("Content-Length: ${body.size}\r\n")
        head.append(extra).append("Connection: close\r\n\r\n")
        write(head.toString().toByteArray()); write(body); flush()
    }

    private fun serve(sock: Socket): Unit = sock.use {
        val input = it.getInputStream().bufferedReader()
        val path = input.readLine()?.split(" ")?.getOrNull(1) ?: return
        val headers = generateSequence { input.readLine()?.takeIf { l -> l.isNotEmpty() } }
            .associate { l -> l.substringBefore(":").trim().lowercase() to l.substringAfter(":").trim() }
        val out = it.getOutputStream()
        when (path) {
            "/file" -> {
                acceptEncoding = headers["accept-encoding"]; cookie = headers["cookie"]
                out.answer(200, "application/pdf", "%PDF-1.7 hello".toByteArray())
            }
            "/moved" -> out.answer(302, null, ByteArray(0), extra = "Location: $base/elsewhere\r\n")
            "/elsewhere" -> { elsewhereHits.incrementAndGet(); out.answer(200, "application/pdf", "other".toByteArray()) }
            "/signin" -> out.answer(200, "text/html; charset=utf-8", "<html>Sign in</html>".toByteArray(), download = false)
            "/proxypage" -> out.answer(200, "text/plain", "Please sign in to continue".toByteArray(), download = false)
            "/big" -> out.answer(200, "application/pdf", ByteArray(2_000))
            "/bigchunked" -> out.answer(200, "application/pdf", ByteArray(2_000), declared = false)
            "/stall" -> {
                out.write("HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment\r\nConnection: close\r\n\r\n".toByteArray())
                out.write(ByteArray(100_000)); out.flush()
                stalled.countDown()
                release.await(20, TimeUnit.SECONDS)
            }
            else -> out.answer(404, null, ByteArray(0))
        }
    }

    @Before fun start() {
        server = ServerSocket(0, 50, InetAddress.getByName("127.0.0.1"))
        base = "http://127.0.0.1:${server.localPort}"
        Thread {
            while (!server.isClosed) {
                val sock = runCatching { server.accept() }.getOrNull() ?: break
                Thread { runCatching { serve(sock) } }.apply { isDaemon = true }.start()
            }
        }.apply { isDaemon = true }.start()
    }

    @After fun stop() {
        release.countDown()
        server.close()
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
        // Nor a page of another type that does not say it is a download (a proxy's, say).
        assertNull(fetch(d, "/proxypage"))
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
