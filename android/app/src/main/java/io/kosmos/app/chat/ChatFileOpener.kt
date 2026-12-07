package io.kosmos.app.chat

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.util.Log
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import io.kosmos.app.R
import io.kosmos.app.board.ChatFiles
import io.kosmos.app.board.ChatFiles.CardState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

private const val TAG = "KosmosChatFiles"

/** ChatFiles.MimeLookup through the phone's own MimeTypeMap. */
object PhoneMime : ChatFiles.MimeLookup {
    override fun typeFor(ext: String): String? = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext)
    override fun extFor(type: String): String? = MimeTypeMap.getSingleton().getExtensionFromMimeType(type)
}

/**
 * kosmos#8046 slice E1: where a fetched chat file is kept, under the app's cache in `chatfiles/<file id>/`, the folder
 * res/xml/filepaths.xml shares. Only the file opened last is kept: the next open, and an account change
 * ([forgetAll], from ChatPollers.clear), remove it, as the iPhone removes its copy when Quick Look closes
 * (BoardClient.closed). Android does not say when the other app is done with it.
 */
object ChatFileStore {
    @Volatile private var root: File? = null

    fun folder(context: Context): File = File(context.cacheDir, "chatfiles").also { root = it }

    /** Every kept file, or every one but [keep]'s folder. Never anything outside chatfiles/. */
    fun forgetAll(keep: String? = null) {
        val dir = root ?: return
        dir.listFiles()?.forEach { if (it.name != keep) it.deleteRecursively() }
    }
}

/**
 * kosmos#8046 slice E1: a file card's tap. Fetches the file from the Mac through the chat's session and hands it to an
 * app on the phone that opens its type (ACTION_VIEW, read grant only). The iPhone's BoardClient.fetchFile, with
 * Android's hand-over in place of Quick Look. Its decisions are ChatFiles steps (unit-tested); this is network and
 * intent wiring, verified on a device.
 *
 * [scope] is the open chat's own (it ends when the chat closes, so a file is never handed over after the person left);
 * [stillCurrent] says the chat's account is still the one signed in (ChatPollers.scope), checked before the hand-over.
 */
class ChatFileOpener(
    private val context: Context,
    private val mac: String,
    private val cookie: suspend () -> String?,
    private val scope: CoroutineScope,
    private val stillCurrent: () -> Boolean,
) {
    private val _states = MutableStateFlow<Map<String, CardState>>(emptyMap())
    /** Each card's state, by file id (FileCardState). */
    val states: StateFlow<Map<String, CardState>> = _states
    private val _notes = MutableStateFlow<Map<String, String>>(emptyMap())
    /** The line under a card after an open that did not work (ChatFiles.failedLine or noAppLine). */
    val notes: StateFlow<Map<String, String>> = _notes

    /** Whether this phone opens [a] here at all: a web page or markup file never is (ChatFiles.isWebDocument). */
    fun opensHere(a: ChatFiles.Attachment): Boolean = !ChatFiles.isWebDocument(a.name, a.type, PhoneMime)

    fun open(a: ChatFiles.Attachment) {
        if (!opensHere(a) || !ChatFiles.mayOpen(_states.value)) return
        set(a.id, CardState.LOADING, null)
        scope.launch {
            val file = withContext(Dispatchers.IO) { fetch(a) }
            if (!isActive || !stillCurrent()) { set(a.id, CardState.READY, null); return@launch }
            if (file == null) { set(a.id, CardState.FAILED, ChatFiles.failedLine); return@launch }
            if (hand(file, a)) set(a.id, CardState.READY, null) else set(a.id, CardState.FAILED, ChatFiles.noAppLine)
        }
    }

    private fun set(id: String, state: CardState, note: String?) {
        _states.value = _states.value + (id to state)
        _notes.value = if (note == null) _notes.value - id else _notes.value + (id to note)
    }

    /** The file saved under its own folder, or null when it could not be fetched or the answer is not the file. */
    private suspend fun fetch(a: ChatFiles.Attachment): File? {
        val request = ChatFiles.attachmentRequest(mac, a.url, cookie()) ?: return null
        val dir = ChatFileStore.folder(context)
        ChatFileStore.forgetAll(keep = null)   // only the file opened last is kept
        val folder = File(dir, a.id)
        val target = File(folder, ChatFiles.savedName(a.name, a.type, PhoneMime))
        return try {
            val c = (URL(request.url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 60_000
                useCaches = false
                request.headers.forEach { (k, v) -> setRequestProperty(k, v) }
            }
            try {
                if (c.responseCode !in 200..299) return null
                if (c.contentLengthLong > ChatFiles.maxFileBytes) return null
                // The gate's sign-in page can stand in for the file (Board.fileAnswerAccepted).
                if (!ChatFiles.fileAnswerAccepted(false, c.contentType.orEmpty(), c.getHeaderField("Content-Disposition").orEmpty(), PhoneMime)) return null
                folder.mkdirs()
                var total = 0L
                c.inputStream.use { input ->
                    target.outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            total += n
                            if (total > ChatFiles.maxFileBytes) throw IOException("over the cap")
                            out.write(buf, 0, n)
                        }
                    }
                }
                target
            } finally {
                c.disconnect()
            }
        } catch (e: Exception) {
            Log.w(TAG, "a chat file could not be fetched", e)
            folder.deleteRecursively()
            null
        }
    }

    /** Hands [file] to an app that opens its type; false when no app on the phone does. */
    private fun hand(file: File, a: ChatFiles.Attachment): Boolean {
        val uri = FileProvider.getUriForFile(context, context.getString(R.string.providerAuthority), file)
        val ext = file.name.substringAfterLast('.', "").lowercase()
        val type = ChatFiles.bareType(a.type).takeIf { it.isNotEmpty() && '/' in it }
            ?: PhoneMime.typeFor(ext) ?: "application/octet-stream"
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, type)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return try {
            context.startActivity(intent); true
        } catch (_: ActivityNotFoundException) {
            false
        }
    }
}
