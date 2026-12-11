package io.kosmos.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.chat.ChatFileOpener
import io.kosmos.app.chat.ChatFileStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.io.File

/**
 * kosmos#8046 slice E1: the hand-over itself (ChatFileOpener.hand), on the app's real manifest and FileProvider paths,
 * so the provider sharing `chatfiles/<id>/<name>`, the read grant, the type, and the "no app" line are measured.
 */
@RunWith(RobolectricTestRunner::class)
class ChatFileHandOverTest {

    private val ctx: Context = ApplicationProvider.getApplicationContext()
    private val opener = ChatFileOpener(ctx, "https://studio.kosmosplus.com", cookie = { null },
        scope = CoroutineScope(Dispatchers.Unconfined), stillCurrent = { true })

    @Before fun types() {
        shadowOf(MimeTypeMap.getSingleton()).addExtensionMimeTypeMapping("pdf", "application/pdf")
    }

    private fun kept(name: String = "Q3.pdf"): File =
        File(File(ChatFileStore.folder(ctx), "0123456789abcdef01234567").apply { mkdirs() }, name).apply { writeText("%PDF") }

    // One test, on purpose: FileProvider caches its paths once per process, and Robolectric gives each test its own
    // data folder, so a second test would be checked against the first one's folder (and the "not shared" case would
    // pass for that wrong reason). Here the first hand-over proves the paths are this test's before the others run.
    @Test fun aKeptFileGoesReadOnlyThroughTheProviderNoAppSaysSoAndAnUnsharedFileFailsWithoutACrash() {
        val app = ApplicationProvider.getApplicationContext<android.app.Application>()
        val note = opener.hand(kept())
        assertNull("hand said: $note", note)
        val sent: Intent = shadowOf(app).nextStartedActivity
        assertNotNull(sent)
        assertEquals(Intent.ACTION_VIEW, sent.action)
        assertEquals("application/pdf", sent.type)
        val uri: Uri = sent.data!!
        assertEquals("content", uri.scheme)
        assertEquals(ctx.getString(R.string.providerAuthority), uri.authority)
        assertEquals("/chat_files/0123456789abcdef01234567/Q3.pdf", uri.path)
        assertTrue(sent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0)
        assertEquals(0, sent.flags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION)

        // A file outside the shared folder: a failure with a try again, never a crash.
        val outside = File(ctx.filesDir, "Q3.pdf").apply { writeText("%PDF") }
        assertEquals(ChatFiles.failedLine, opener.hand(outside))

        // No app answers the type.
        shadowOf(app).checkActivities(true)
        assertEquals(ChatFiles.noAppLine, opener.hand(kept()))
    }
}
