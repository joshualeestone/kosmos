package io.kosmos.app

import android.content.Context
import android.content.Intent
import android.os.Build
import android.provider.MediaStore
import androidx.test.core.app.ApplicationProvider
import io.kosmos.app.shell.OpenableDocument
import io.kosmos.app.shell.OpenableDocuments
import io.kosmos.app.shell.OpenablePhoto
import io.kosmos.app.shell.OpenablePhotos
import io.kosmos.app.shell.openable
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.util.ReflectionHelpers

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

    @Test fun onlyADocumentIntentGetsIt() {
        // The rule itself; photosOnAPhoneWithNoPhotoPicker drives the photo contracts' fallback branch.
        assertTrue(openable(Intent(Intent.ACTION_OPEN_DOCUMENT).setType("image/*")).hasCategory(Intent.CATEGORY_OPENABLE))
        // The photo picker's own action is left alone: it is not a document intent.
        assertFalse(openable(Intent("android.provider.action.PICK_IMAGES")).hasCategory(Intent.CATEGORY_OPENABLE))
        // On this SDK the photo picker exists, so the photo contract still sends its own action, unchanged.
        val photo = OpenablePhoto().createIntent(context, PickVisualMediaRequest(PickVisualMedia.ImageOnly))
        assertEquals(MediaStore.ACTION_PICK_IMAGES, photo.action)
        assertEquals("image/*", photo.type)
        assertFalse(photo.hasCategory(Intent.CATEGORY_OPENABLE))
        val photos = OpenablePhotos().createIntent(context, PickVisualMediaRequest(PickVisualMedia.ImageOnly))
        assertEquals(MediaStore.ACTION_PICK_IMAGES, photos.action)
        assertTrue(photos.hasExtra(MediaStore.EXTRA_PICK_IMAGES_MAX))
        assertFalse(photos.hasCategory(Intent.CATEGORY_OPENABLE))
    }

    @Test fun photosOnAPhoneWithNoPhotoPicker() {
        // androidx picks its branch from Build.VERSION.SDK_INT; under Robolectric neither the Play nor the system
        // fallback picker resolves, so at API 29 both photo contracts reach their plain ACTION_OPEN_DOCUMENT fallback.
        val sdk = Build.VERSION.SDK_INT
        ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", 29)
        try {
            val request = PickVisualMediaRequest(PickVisualMedia.ImageOnly)
            // Control: the stock contract reaches the fallback (so the branch is driven) and adds no category there.
            val stock = PickVisualMedia().createIntent(context, request)
            assertEquals(Intent.ACTION_OPEN_DOCUMENT, stock.action)
            assertFalse(stock.hasCategory(Intent.CATEGORY_OPENABLE))
            val photo = OpenablePhoto().createIntent(context, request)
            assertEquals(Intent.ACTION_OPEN_DOCUMENT, photo.action)
            assertTrue(photo.hasCategory(Intent.CATEGORY_OPENABLE))
            val photos = OpenablePhotos().createIntent(context, request)
            assertEquals(Intent.ACTION_OPEN_DOCUMENT, photos.action)
            assertTrue(photos.hasCategory(Intent.CATEGORY_OPENABLE))
            assertTrue(photos.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false))
        } finally {
            ReflectionHelpers.setStaticField(Build.VERSION::class.java, "SDK_INT", sdk)
        }
    }

    @Test fun controlTheStockContractLacksIt() {
        val stock = androidx.activity.result.contract.ActivityResultContracts.OpenDocument().createIntent(context, arrayOf("*/*"))
        assertFalse("androidx 1.9.2 adds no CATEGORY_OPENABLE; if it starts to, these subclasses can go", stock.hasCategory(Intent.CATEGORY_OPENABLE))
    }
}
