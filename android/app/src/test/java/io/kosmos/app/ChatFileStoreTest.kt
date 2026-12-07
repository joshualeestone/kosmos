package io.kosmos.app

import io.kosmos.app.chat.ChatFileStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

/** kosmos#8046 slice E1: where chat files are kept on the phone (ChatFileStore), on a real folder. */
class ChatFileStoreTest {

    @get:Rule val tmp = TemporaryFolder()

    private val a = "0123456789abcdef01234567"
    private val b = "ffffffffffffffffffffffff"

    private fun dir(): File = tmp.newFolder("chatfiles")
    private fun kept(dir: File, id: String, name: String, text: String) =
        File(File(dir, id).apply { mkdirs() }, name).apply { writeText(text) }
    /** A staging folder holding [name], returned so place() is handed it as the fetch hands its own. */
    private fun staged(dir: File, id: String, name: String, text: String): File =
        ChatFileStore.staging(dir, id).apply { mkdirs(); File(this, name).writeText(text) }

    /** The deletes run off the main thread: wait for them, up to five seconds. */
    private fun settled(dir: File, want: Set<String>): Set<String> {
        val end = System.currentTimeMillis() + 5_000
        while (dir.list()!!.toSet() != want && System.currentTimeMillis() < end) Thread.sleep(20)
        return dir.list()!!.toSet()
    }

    @Test fun aCopyStopsPastTheCapOrWhenNoLongerWantedAndSaysItIsAlive() {
        fun copy(size: Int, cap: Long, wanted: () -> Boolean = { true }, alive: () -> Unit = {}): Pair<Long, ByteArray> {
            val out = java.io.ByteArrayOutputStream()
            val n = ChatFileStore.copyCapped(java.io.ByteArrayInputStream(ByteArray(size) { it.toByte() }), out, cap, wanted, alive)
            return n to out.toByteArray()
        }
        val (n, bytes) = copy(200_000, 200_000)
        assertEquals(200_000L, n)
        assertEquals(200_000, bytes.size)
        assertEquals(7.toByte(), bytes[7])
        try { copy(200_001, 200_000); fail("expected the cap") } catch (e: IOException) { assertEquals("over the cap", e.message) }
        var asked = 0
        try { copy(200_000, 1L shl 30, wanted = { ++asked < 2 }); fail("expected a stop") } catch (e: IOException) { assertEquals("the chat closed", e.message) }
        var beats = 0
        copy(9 shl 20, 1L shl 30, alive = { beats++ })
        assertEquals(2, beats)   // at 4 MB and 8 MB
    }

    @Test fun aWholeDownloadTakesItsPlaceAndTheRestGoOnlyAfterItIsHandedOver() {
        val d = dir()
        kept(d, b, "old.pdf", "other file")
        val st = staged(d, a, "new.pdf", "new")
        val f = ChatFileStore.place(d, a, "new.pdf", st)
        assertEquals("new", f.readText())
        assertEquals(File(File(d, a), "new.pdf"), f)
        // Placing clears nothing else: another chat's file may not have been handed over yet.
        assertEquals(setOf(a, b), d.list()!!.toSet())
        // Once this one is handed over, the opener clears the rest.
        ChatFileStore.forgetKeptBut(d, keep = a)
        assertEquals(setOf(a), d.list()!!.toSet())
    }

    @Test fun theSameFileFetchedAgainReplacesItsEarlierCopy() {
        val d = dir()
        kept(d, a, "q.pdf", "first")
        val st = staged(d, a, "q.pdf", "second")
        assertEquals("second", ChatFileStore.place(d, a, "q.pdf", st).readText())
        assertEquals(setOf(a), d.list()!!.toSet())
    }

    @Test fun aDownloadThatCannotBeMovedInPutsTheEarlierCopyBack() {
        val d = dir()
        kept(d, a, "q.pdf", "first")
        // No staging folder: the move into place fails.
        try { ChatFileStore.place(d, a, "q.pdf", File(d, ".incoming-missing")); fail("expected the move to fail") } catch (_: IOException) { }
        assertEquals("first", File(File(d, a), "q.pdf").readText())
        assertEquals(setOf(a), d.list()!!.toSet())
    }

    @Test fun anotherChatsDownloadInFlightIsLeftAndAStaleOneIsSwept() {
        val d = dir()
        val now = 10_000_000_000L
        val theirs = staged(d, b, "theirs.pdf", "x").apply { setLastModified(now - 60_000) }
        val stale = "aaaaaaaaaaaaaaaaaaaaaaaa"
        staged(d, stale, "dead.pdf", "x").setLastModified(now - ChatFileStore.staleStagingMs - 1)
        File(d, ".gone-1-$stale").apply { mkdirs() }   // a discard the app was ended in the middle of
        // Another chat's earlier copy, moved aside until its replacement lands, fresh and stale.
        val c = "cccccccccccccccccccccccc"
        File(d, ".replaced-$c").apply { mkdirs(); setLastModified(now - 60_000) }
        File(d, ".replaced-$stale").apply { mkdirs(); setLastModified(now - ChatFileStore.staleStagingMs - 1) }
        kept(d, a, "mine.pdf", "x")
        ChatFileStore.forgetKeptBut(d, keep = a, now = now)
        assertEquals(setOf(a, theirs.name, ".replaced-$c"), d.list()!!.toSet())
    }

    @Test fun aSignInForgetsEverythingButNothingOutsideTheFolder() {
        val d = dir()
        val outside = tmp.newFile("keep-me.txt")
        kept(d, a, "x.pdf", "x")
        staged(d, b, "y.pdf", "y")
        // The path a sign-in takes (forgetAll(context) is this on the cache's folder).
        ChatFileStore.forgetAll(d)
        // At once: nothing is kept under its own name; whatever is still being deleted is inside the folder.
        assertTrue(d.list()!!.all { it.startsWith(".gone-") })
        assertEquals(emptySet<String>(), settled(d, emptySet()))
        assertTrue(outside.exists())
        assertTrue(d.exists())
    }

    @Test fun aDiscardedFileIsOutOfTheWayAtOnceAndGoneSoonAfter() {
        val d = dir()
        kept(d, a, "x.pdf", "x")
        ChatFileStore.discard(File(d, a))
        assertFalse(File(d, a).exists())
        // A fetch of the same file that starts now is not what the late delete removes.
        kept(d, a, "x.pdf", "again")
        assertEquals(setOf(a), settled(d, setOf(a)))
        assertEquals("again", File(File(d, a), "x.pdf").readText())
    }
}
