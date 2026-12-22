package io.kosmos.app.shell

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import android.webkit.GeolocationPermissions
import android.webkit.JsPromptResult
import android.webkit.JsResult
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebView
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState

private const val TAG = "KosmosAttach"

/**
 * The one WebChromeClient the board's WebView has (kosmos#8046; Liu Kang's review of #10041 and #10090): it reports the
 * page's load progress (text size: a check skipped under 100 runs at 100), and the attach slice's remembered client
 * below extends it with the file chooser. A WebView keeps one chrome client, so a second assignment would silently
 * replace the first (ChromeClientGuardTest pins one).
 *
 * Its dialog policy, agreed with the attach slice: answer as no client did. Alert, confirm and prompt are cancelled, a
 * leave-page check lets the page go, and a location request is refused. With a client that does not answer them, the
 * WebView would show its own dialogs and leave a location request waiting. The board uses none of them in the app;
 * showing them is its own decision.
 */
open class BoardChromeClient(private val onProgress: (Int) -> Unit = {}) : WebChromeClient() {
    override fun onProgressChanged(view: WebView, newProgress: Int) {
        super.onProgressChanged(view, newProgress)
        onProgress(newProgress)
    }
    override fun onJsAlert(view: WebView, url: String?, message: String?, result: JsResult): Boolean { result.cancel(); return true }
    override fun onJsConfirm(view: WebView, url: String?, message: String?, result: JsResult): Boolean { result.cancel(); return true }
    override fun onJsPrompt(view: WebView, url: String?, message: String?, defaultValue: String?, result: JsPromptResult): Boolean { result.cancel(); return true }
    override fun onJsBeforeUnload(view: WebView, url: String?, message: String?, result: JsResult): Boolean { result.confirm(); return true }
    override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) { callback?.invoke(origin, false, false) }
}

/**
 * kosmos#8046 slice 3 (attach): the thin wiring that makes a board `<input type=file>` work inside the app. Without a
 * WebChromeClient overriding onShowFileChooser the WebView does nothing on such a tap (attach in a chat, a picture).
 * Which picker opens is FileChooserLogic.picker, the answer-once contract is FileChooserLogic.show and OneAnswer, and
 * which launcher and media type a picker reaches is [Launchers]: all unit-tested. Not tested here: the Compose
 * registration itself, the answer given when the composable is disposed, and what only a device shows, that each
 * picker opens and returns its files to the page.
 *
 * Known limits, named:
 *  - The activity recreated while a picker is open rebuilds the WebView and its page: a text-size or language change
 *    (a rotation and a light/dark switch are handled in place, kosmos#11678), or, more often on a low-memory phone, Android ending the
 *    app while the picker is in front. Then
 *    the old page's chooser is gone, the pick is dropped, and anything half-typed on the page goes with it (OneAnswer,
 *    nothing waiting). The person picks again on the new page; carrying the pick across would need the page's state
 *    carried too.
 *  - An input's `capture` (FileChooserParams.isCaptureEnabled) is not honoured: no camera in this piece (#8046 notes
 *    it as a follow-up). The board has no capture input today.
 *  - A folder or save chooser (MODE_OPEN_FOLDER, MODE_SAVE) opens the single-file picker. The board has none today.
 *  - A notification tapped while a picker is open loads a new page. Either way the person picks again: most likely
 *    the tap's CLEAR_TOP (PushNotices.tapIntent) closes a picker sitting in the app's task, which answers the old
 *    page's chooser with nothing; if the picker survives the tap, its pick answers the old page's chooser and the
 *    files go nowhere (if that callback refuses the answer, OneAnswer logs it). Reasoned from the code, not measured
 *    on a device. The fix belongs after the agents slice of #8046 lands, since that changes how a tap loads the page.
 *
 * Page dialogs and location requests are answered as with no client ([BoardChromeClient], which this extends): agreed
 * with the text size slice, since the board calls no alert, confirm or prompt today. [onProgress] gets the page's load
 * progress (text size), read through rememberUpdatedState so the remembered client calls the newest one.
 */
@Composable
fun rememberBoardChromeClient(onProgress: (Int) -> Unit = {}): WebChromeClient {
    val progress by rememberUpdatedState(onProgress)
    val pending = remember { FileChooserLogic.OneAnswer<Array<Uri>> { e -> Log.w(TAG, "a page's chooser refused its answer", e) } }
    // One contract object each for the composition, not a new one on every recomposition of BoardHost.
    val one = rememberLauncherForActivityResult(remember { OpenablePhoto() }) { uri -> pending.answer(uri?.let { arrayOf(it) }) }
    val several = rememberLauncherForActivityResult(remember { OpenablePhotos() }) { uris ->
        pending.answer(FileChooserLogic.chosen(uris)?.toTypedArray())
    }
    val doc = rememberLauncherForActivityResult(remember { OpenableDocument() }) { uri -> pending.answer(uri?.let { arrayOf(it) }) }
    val docs = rememberLauncherForActivityResult(remember { OpenableDocuments() }) { uris ->
        pending.answer(FileChooserLogic.chosen(uris)?.toTypedArray())
    }
    // Leaving the composition unregisters the launchers, so a picker still open could never answer: answer the page
    // with nothing chosen, so its WebView (should it outlive this) still offers the next chooser. A WebView already torn
    // down may refuse it; OneAnswer logs that refusal and goes on. Keyed on Unit: a dispose hook, nothing to restart on.
    DisposableEffect(Unit) { onDispose { pending.answer(null) } }
    val launchers by rememberUpdatedState(remember(one, several, doc, docs) { Launchers(one::launch, several::launch, doc::launch, docs::launch) })

    return remember {
        object : BoardChromeClient({ p -> progress(p) }) {
            override fun onShowFileChooser(
                webView: WebView,
                filePathCallback: ValueCallback<Array<Uri>>,
                fileChooserParams: FileChooserParams,
            ): Boolean {
                val picker = FileChooserLogic.pickerFor(fileChooserParams.acceptTypes, fileChooserParams.mode)
                return FileChooserLogic.show(pending, picker, { filePathCallback.onReceiveValue(it) }) { p ->
                    try {
                        launchers.open(p)
                    } catch (e: RuntimeException) {
                        // Logged so "the tap did nothing" can be traced on a device. Rethrown on purpose: it is how
                        // show() learns no picker opened, and answers the page null.
                        Log.w(TAG, "no picker opened for $p", e)
                        throw e
                    }
                }
            }
        }
    }
}

/**
 * The document pickers ask only for files that can actually be read. androidx adds no CATEGORY_OPENABLE (read from
 * activity 1.9.2's bytecode), so the picker would also list virtual files, such as a Google Doc in Drive, which no app
 * can open as bytes: the page would get a file it cannot read. Chromium's own chooser adds the category for the same
 * reason. The photo pickers need it too: where no photo picker is found (below API 30, or API 30 to 32 without the
 * SDK extension, when no Play or system fallback picker resolves, which this app's lack of a <queries> entry for them
 * makes likely) androidx falls back to the same plain ACTION_OPEN_DOCUMENT. [openable] adds the category to that
 * intent only, since the photo picker's own actions are not document intents. OpenableDocumentTest pins the rule, the
 * document contracts, and the photo contracts on that fallback (at API 29, against the stock contract).
 */
internal fun openable(intent: Intent): Intent =
    if (intent.action == Intent.ACTION_OPEN_DOCUMENT) intent.addCategory(Intent.CATEGORY_OPENABLE) else intent

internal class OpenableDocument : ActivityResultContracts.OpenDocument() {
    override fun createIntent(context: Context, input: Array<String>): Intent = openable(super.createIntent(context, input))
}

internal class OpenableDocuments : ActivityResultContracts.OpenMultipleDocuments() {
    override fun createIntent(context: Context, input: Array<String>): Intent = openable(super.createIntent(context, input))
}

internal class OpenablePhoto : PickVisualMedia() {
    override fun createIntent(context: Context, input: PickVisualMediaRequest): Intent =
        openable(super.createIntent(context, input))
}

internal class OpenablePhotos : ActivityResultContracts.PickMultipleVisualMedia() {
    override fun createIntent(context: Context, input: PickVisualMediaRequest): Intent =
        openable(super.createIntent(context, input))
}

/** The four registered pickers, as the plain functions that open them (JVM-tested with recording functions). */
internal class Launchers(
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

    internal fun mediaType(p: FileChooserLogic.Picker.Photos): PickVisualMedia.VisualMediaType =
        p.exactType?.let { PickVisualMedia.SingleMimeType(it) } ?: when (p.media) {
            FileChooserLogic.Media.IMAGES -> PickVisualMedia.ImageOnly
            FileChooserLogic.Media.VIDEOS -> PickVisualMedia.VideoOnly
            FileChooserLogic.Media.IMAGES_AND_VIDEOS -> PickVisualMedia.ImageAndVideo
        }
}
