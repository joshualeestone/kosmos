package io.kosmos.app

import android.content.Context
import android.content.Intent
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.OpenableDocument
import io.kosmos.app.shell.OpenableDocuments
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * kosmos#8046 slice 3 (attach): the document picker asks only for files that can be opened as bytes
 * (CATEGORY_OPENABLE), so a virtual file such as a Google Doc in Drive is not offered to the page. The control is
 * androidx's own contract, which builds the same intent without the category.
 */
@RunWith(RobolectricTestRunner::class)
class OpenableDocumentTest {

    private val context: Context = ApplicationProvider.getApplicationContext()

    @Test fun oneFileAsksForOpenableFiles() {
        val intent = OpenableDocument().createIntent(context, arrayOf("text/plain", "text/csv"))
        assertEquals(Intent.ACTION_OPEN_DOCUMENT, intent.action)
        assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE))
        assertEquals(listOf("text/plain", "text/csv"), intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.toList())
        assertFalse(intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
    }

    @Test fun severalFilesAskForOpenableFiles() {
        val intent = OpenableDocuments().createIntent(context, arrayOf("*/*"))
        assertTrue(intent.hasCategory(Intent.CATEGORY_OPENABLE))
        assertTrue(intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
    }

    @Test fun controlTheStockContractLacksIt() {
        val stock = androidx.activity.result.contract.ActivityResultContracts.OpenDocument().createIntent(context, arrayOf("*/*"))
        assertFalse("androidx 1.9.2 adds no CATEGORY_OPENABLE; if it starts to, these subclasses can go", stock.hasCategory(Intent.CATEGORY_OPENABLE))
    }
}
