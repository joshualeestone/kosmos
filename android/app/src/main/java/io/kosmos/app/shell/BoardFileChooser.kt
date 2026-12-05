package io.kosmos.app.shell

import android.net.Uri
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState

/**
 * kosmos#8046 slice 3 (attach): the thin wiring that makes a board `<input type=file>` work inside the app. Without a
 * WebChromeClient overriding onShowFileChooser the WebView does nothing on such a tap (attach in a chat, a picture).
 * Which picker opens is decided by FileChooserLogic.picker (unit-tested); that every chooser is answered exactly once
 * is FileChooserLogic.OneAnswer (unit-tested). What only a device shows: that each picker opens and returns its files
 * to the page.
 */
@Composable
fun rememberBoardChromeClient(): WebChromeClient {
    val pending = remember { FileChooserLogic.OneAnswer<Array<Uri>>() }
    val one = rememberLauncherForActivityResult(PickVisualMedia()) { uri -> pending.answer(uri?.let { arrayOf(it) }) }
    val several = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
        pending.answer(uris.takeIf { it.isNotEmpty() }?.toTypedArray())
    }
    val doc = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> pending.answer(uri?.let { arrayOf(it) }) }
    val docs = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        pending.answer(uris.takeIf { it.isNotEmpty() }?.toTypedArray())
    }
    val launchers by rememberUpdatedState(Launchers(one::launch, several::launch, doc::launch, docs::launch))

    return remember {
        object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                val picker = FileChooserLogic.picker(
                    fileChooserParams.acceptTypes?.toList(),
                    fileChooserParams.mode == FileChooserParams.MODE_OPEN_MULTIPLE,
                )
                pending.begin { filePathCallback.onReceiveValue(it) }
                return try {
                    launchers.open(picker)
                    true
                } catch (e: RuntimeException) {
                    // No app answers the intent (ActivityNotFoundException), or the launcher is not registered yet:
                    // returning false tells the WebView no chooser opened, so the callback must not be called too.
                    pending.abandon()
                    false
                }
            }
        }
    }
}

/** The four registered pickers, as the plain functions that open them. */
private class Launchers(
    val photo: (PickVisualMediaRequest) -> Unit,
    val photos: (PickVisualMediaRequest) -> Unit,
    val document: (Array<String>) -> Unit,
    val documents: (Array<String>) -> Unit,
) {
    fun open(picker: FileChooserLogic.Picker) {
        when (picker) {
            is FileChooserLogic.Picker.Photos -> {
                val request = PickVisualMediaRequest(mediaType(picker))
                if (picker.multiple) photos(request) else photo(request)
            }
            is FileChooserLogic.Picker.Documents -> {
                val types = picker.mimeTypes.toTypedArray()
                if (picker.multiple) documents(types) else document(types)
            }
        }
    }

    private fun mediaType(p: FileChooserLogic.Picker.Photos): PickVisualMedia.VisualMediaType =
        p.exactType?.let { PickVisualMedia.SingleMimeType(it) } ?: when (p.media) {
            FileChooserLogic.Media.IMAGES -> PickVisualMedia.ImageOnly
            FileChooserLogic.Media.VIDEOS -> PickVisualMedia.VideoOnly
            FileChooserLogic.Media.IMAGES_AND_VIDEOS -> PickVisualMedia.ImageAndVideo
        }
}
