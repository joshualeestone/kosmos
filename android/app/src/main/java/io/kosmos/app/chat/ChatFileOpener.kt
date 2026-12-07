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
import kotlinx.coroutines.awaitCancellation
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
 * res/xml/filepaths.xml shares. Only the file opened last is kept: the next open, and a sign-in ([forgetAll], from
 * MainActivity's onSignedIn, with ChatPollers.clear), remove it, as the iPhone removes its copy when Quick Look closes
 * (BoardClient.closed). Android does not say when the other app is done with it. Read from the Context each time, so a
 * process started fresh (after the app was ended) still finds a file an earlier one kept.
 */
object ChatFileStore {
    fun folder(context: Context): File = File(context.cacheDir, "chatfiles")

    /** Every kept file and every download in flight (a sign-in). Never anything outside chatfiles/. One folder at most,
     *  so it is removed where it is asked. */
    fun forgetAll(context: Context) {
        folder(context).listFiles()?.forEach { it.deleteRecursively() }
    }

    /** Every kept file but [keep]'s, leaving any download still being written (`.incoming-*`), which may be another
     *  chat's (round 5), unless it is an hour old: a download the app was ended in the middle of (round 6). */
    fun forgetKeptBut(context: Context, keep: String) {
        val stale = System.currentTimeMillis() - 60 * 60 * 1000L
        folder(context).listFiles()?.forEach {
            val inFlight = it.name.startsWith(".incoming-") && it.lastModified() > stale
            if (it.name != keep && !inFlight) it.deleteRecursively()
        }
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

    /** Whether this phone opens [a] here at all (ChatFiles.opensHere: never a web page, markup file or app package). */
    fun opensHere(a: ChatFiles.Attachment): Boolean = ChatFiles.opensHere(a, PhoneMime)

    fun open(a: ChatFiles.Attachment) {
        if (!opensHere(a) || !ChatFiles.mayOpen(_states.value)) return
        set(a.id, CardState.LOADING, null)
        scope.launch {
            // Kept in a var from inside the fetch, so a file that landed just as the chat closed is still known here and
            // removed (review round 2): a file is kept on the phone only once it was handed over.
            var landed: File? = null
            val file = try {
                withContext(Dispatchers.IO) { fetch(a).also { landed = it } }
            } finally {
                if (!isActive || !stillCurrent()) landed?.parentFile?.deleteRecursively()
            }
            if (!stillCurrent()) { set(a.id, CardState.READY, null); return@launch }
            if (file == null) { set(a.id, CardState.FAILED, ChatFiles.failedLine); return@launch }
            if (hand(file)) set(a.id, CardState.READY, null)
            else {
                file.parentFile?.deleteRecursively()   // round 3: a file is kept only once it was handed over
                set(a.id, CardState.FAILED, ChatFiles.noAppLine)
            }
        }
    }

    private fun set(id: String, state: CardState, note: String?) {
        _states.value = _states.value + (id to state)
        _notes.value = if (note == null) _notes.value - id else _notes.value + (id to note)
    }

    /** The file saved under its own folder, or null when it could not be fetched or the answer is not the file. */
    private suspend fun fetch(a: ChatFiles.Attachment): File? {
        val job = kotlin.coroutines.coroutineContext[kotlinx.coroutines.Job]
        val request = ChatFiles.attachmentRequest(mac, a.url, cookie()) ?: return null
        val dir = ChatFileStore.folder(context)
        // Written into its own staging folder and moved into place only once whole (round 4), so a fetch that fails
        // never touches a file already kept, the same file's earlier copy included.
        val name = ChatFiles.savedName(a.name, a.type, PhoneMime)
        val staging = File(dir, ".incoming-" + a.id)
        val folder = File(dir, a.id)
        return try {
            val c = (URL(request.url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 60_000
                useCaches = false
                request.headers.forEach { (k, v) -> setRequestProperty(k, v) }
            }
            // A chat closed mid-read ends the connection at once, rather than when a stalled read times out (round 2): a
            // child of this fetch is cancelled the moment the chat's scope is, and its finally disconnects. (A completion
            // handler would wait for this blocking read to end first.)
            val stop = job?.let { parent ->
                CoroutineScope(parent + Dispatchers.IO).launch { try { awaitCancellation() } finally { c.disconnect() } }
            }
            try {
                if (c.responseCode !in 200..299) return null
                if (c.contentLengthLong > ChatFiles.maxFileBytes) return null
                // The gate's sign-in page can stand in for the file (Board.fileAnswerAccepted).
                if (!ChatFiles.fileAnswerAccepted(false, c.contentType.orEmpty(), c.getHeaderField("Content-Disposition").orEmpty(), PhoneMime)) return null
                staging.deleteRecursively()
                staging.mkdirs()
                var total = 0L
                c.inputStream.use { input ->
                    File(staging, name).outputStream().use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = input.read(buf)
                            if (n < 0) break
                            total += n
                            if (total > ChatFiles.maxFileBytes) throw IOException("over the cap")
                            // The chat closed: the read stops here rather than finishing a file nobody will see.
                            if (job?.isActive == false) throw IOException("the chat closed")
                            out.write(buf, 0, n)
                        }
                    }
                }
                // Only the file opened last is kept, and only once this one is whole (round 3). The cost, accepted: an app
                // still reading the earlier file loses it now, when the person has opened another (round 4).
                // The earlier copy of this same file is moved aside, not deleted, until the new one is in place, and put
                // back if the move fails (round 6).
                val aside = File(dir, ".replaced-" + a.id)
                aside.deleteRecursively()
                if (folder.exists() && !folder.renameTo(aside)) throw IOException("could not move the earlier copy aside")
                if (!staging.renameTo(folder)) {
                    aside.renameTo(folder)
                    throw IOException("could not move the file into place")
                }
                aside.deleteRecursively()
                ChatFileStore.forgetKeptBut(context, keep = a.id)
                File(folder, name)
            } finally {
                stop?.cancel()
                c.disconnect()
            }
        } catch (e: Exception) {
            // Only blocking calls are in the try, so no CancellationException can be caught here: a closed chat reaches
            // it as the IOException its disconnect causes. A suspending call added inside would need it rethrown.
            Log.w(TAG, "a chat file could not be fetched", e)
            staging.deleteRecursively()
            null
        }
    }

    /** Hands [file] to an app that opens its type (by its saved name, ChatFiles.intentType); false when no app on the
     *  phone does or the hand-over failed, which the card says and never crashes the app. */
    private fun hand(file: File): Boolean = try {
        val uri = FileProvider.getUriForFile(context, context.getString(R.string.providerAuthority), file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, ChatFiles.intentType(file.name, PhoneMime))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent); true
    } catch (_: ActivityNotFoundException) {
        false
    } catch (e: Exception) {
        Log.w(TAG, "a chat file could not be handed over", e)
        false
    }
}
