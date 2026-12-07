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
    private fun staged(dir: File, id: String, name: String, text: String) =
        File(ChatFileStore.staging(dir, id).apply { mkdirs() }, name).apply { writeText(text) }

    @Test fun aWholeDownloadTakesItsPlaceAndIsTheOnlyFileKept() {
        val d = dir()
        kept(d, b, "old.pdf", "other file")
        staged(d, a, "new.pdf", "new")
        val f = ChatFileStore.place(d, a, "new.pdf")
        assertEquals("new", f.readText())
        assertEquals(File(File(d, a), "new.pdf"), f)
        assertEquals(setOf(a), d.list()!!.toSet())
    }

    @Test fun theSameFileFetchedAgainReplacesItsEarlierCopy() {
        val d = dir()
        kept(d, a, "q.pdf", "first")
        staged(d, a, "q.pdf", "second")
        assertEquals("second", ChatFileStore.place(d, a, "q.pdf").readText())
        assertEquals(setOf(a), d.list()!!.toSet())
    }

    @Test fun aDownloadThatCannotBeMovedInPutsTheEarlierCopyBack() {
        val d = dir()
        kept(d, a, "q.pdf", "first")
        // No staging folder: the move into place fails.
        try { ChatFileStore.place(d, a, "q.pdf"); fail("expected the move to fail") } catch (_: IOException) { }
        assertEquals("first", File(File(d, a), "q.pdf").readText())
        assertFalse(File(d, ".replaced-$a").exists())
    }

    @Test fun anotherChatsDownloadInFlightIsLeftAndAStaleOneIsSwept() {
        val d = dir()
        val now = 10_000_000_000L
        staged(d, b, "theirs.pdf", "x")
        ChatFileStore.staging(d, b).setLastModified(now - 60_000)
        val stale = "aaaaaaaaaaaaaaaaaaaaaaaa"
        staged(d, stale, "dead.pdf", "x")
        ChatFileStore.staging(d, stale).setLastModified(now - ChatFileStore.staleStagingMs - 1)
        // Another chat's earlier copy, moved aside until its replacement lands (round 8), fresh and stale.
        val c = "cccccccccccccccccccccccc"
        File(d, ".replaced-$c").apply { mkdirs(); setLastModified(now - 60_000) }
        File(d, ".replaced-$stale").apply { mkdirs(); setLastModified(now - ChatFileStore.staleStagingMs - 1) }
        kept(d, a, "mine.pdf", "x")
        ChatFileStore.forgetKeptBut(d, keep = a, now = now)
        assertEquals(setOf(a, ".incoming-$b", ".replaced-$c"), d.list()!!.toSet())
    }

    @Test fun aSignInForgetsEverythingButNothingOutsideTheFolder() {
        val d = dir()
        val outside = tmp.newFile("keep-me.txt")
        kept(d, a, "x.pdf", "x")
        staged(d, b, "y.pdf", "y")
        ChatFileStore.forgetAll(d)
        assertTrue(d.list()!!.isEmpty())
        assertTrue(outside.exists())
    }
}
