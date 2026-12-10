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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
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

    /** Every kept file and every download in flight (a sign-in). Never anything outside chatfiles/. */
    fun forgetAll(context: Context) = forgetAll(folder(context))

    /** [forgetAll] on the folder itself: each entry is [discard]ed, so it stays inside the folder until its delete
     *  ends, where the next sweep takes it if the app was ended first. */
    fun forgetAll(dir: File) {
        dir.listFiles()?.forEach { discard(it) }
    }

    private val sweeper = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Moves [f] out of the way at once (a rename beside it, cheap on any thread) and deletes it off the main thread:
     *  a kept file can be 100 MB, and the callers are on the main thread. Moved first, so a fetch of the same file
     *  that starts next is never what the late delete removes. The `.gone-*` name is one every sweep takes. */
    fun discard(f: File) {
        if (!f.exists()) return
        val gone = File(f.parentFile, ".gone-" + System.nanoTime() + "-" + f.name)
        // Moved, it is deleted off the main thread. If it cannot be moved it is deleted where it stands, now: never left
        // under a kept name (a file is kept only once it was handed over), and never deleted late under a name a new
        // fetch may reuse. Rare, so the main thread pays only then.
        if (f.renameTo(gone)) sweeper.launch { gone.deleteRecursively() } else f.deleteRecursively()
    }

    /** Where one download of [id] is written until it is whole: its own folder per fetch, so two fetches of
     *  the same file (two chats) never write into, or clear, each other's. */
    fun staging(dir: File, id: String): File = File(dir, ".incoming-$id-" + System.nanoTime())

    /** Copies [input] to [out], refusing past [cap] bytes and stopping once [stillWanted] says no, both by an
     *  IOException; [alive] runs every 4 MB. Returns the bytes copied. Out of the fetch so it is tested. */
    fun copyCapped(input: InputStream, out: OutputStream, cap: Long, stillWanted: () -> Boolean, alive: () -> Unit): Long {
        val buf = ByteArray(64 * 1024)
        var total = 0L
        while (true) {
            val n = input.read(buf)
            if (n < 0) return total
            total += n
            if (total > cap) throw IOException("over the cap")
            if (!stillWanted()) throw IOException("the chat closed")
            out.write(buf, 0, n)
            if (total / (4L shl 20) != (total - n) / (4L shl 20)) alive()
        }
    }

    /** How long a staging folder may sit before a sweep takes it for one the app was ended in the middle of. */
    const val staleStagingMs = 60 * 60 * 1000L

    /** Every kept file but [keep]'s, leaving another chat's file in flight: a download still being written
     *  (`.incoming-*`) or an earlier copy moved aside until its replacement is in place (`.replaced-*`),
     *  unless it is [staleStagingMs] old, left by an app ended in the middle. */
    fun forgetKeptBut(dir: File, keep: String, now: Long = System.currentTimeMillis()) {
        dir.listFiles()?.forEach {
            val inFlight = (it.name.startsWith(".incoming-") || it.name.startsWith(".replaced-")) &&
                it.lastModified() > now - staleStagingMs
            if (it.name != keep && !inFlight) it.deleteRecursively()
        }
    }

    /**
     * Moves a whole download from [staging] into [id]'s place and returns the file [name] there. The earlier
     * copy of this same file is moved aside, not deleted, until the new one is in place, and put back if the move fails,
     * so a download that does not land never costs the copy already kept. The other kept files stay until this one
     * has been handed over ([forgetKeptBut], from the opener), so placing never clears a file the same opener has not
     * yet handed over. (A file another opener placed is not protected. There are two: the open chat's and a board download's
     * (kosmos#10666), so a chat file opened while a board download is between placing and handing over can remove it before it is
     * handed over.)
     */
    fun place(dir: File, id: String, name: String, staging: File): File {
        val folder = File(dir, id)
        val aside = File(dir, ".replaced-$id-" + System.nanoTime())   // its own per move, as staging is
        if (folder.exists() && !folder.renameTo(aside)) throw IOException("could not move the earlier copy aside")
        aside.setLastModified(System.currentTimeMillis())   // a rename keeps the old time; the sweep reads it as fresh
        if (!staging.renameTo(folder)) {
            aside.renameTo(folder)
            throw IOException("could not move the file into place")
        }
        aside.deleteRecursively()
        return File(folder, name)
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
 * Main thread only: [open] is called from a tap and [scope] must run on the main thread (ChatHost gives it
 * Dispatchers.Main.immediate), since the one-at-a-time check and each card's state are read and written there unlocked.
 */
class ChatFileOpener(
    private val context: Context,
    private val mac: String,
    private val cookie: suspend () -> String?,
    private val scope: CoroutineScope,
    private val stillCurrent: () -> Boolean,
    /** Whether the app is on screen now: Android 10 and later silently refuse to start another app's screen from
     *  the background, so a file that arrives after the person left is not handed over (ChatFileOpen.run). */
    private val foreground: () -> Boolean = { true },
    /** Debug fixtures only (ChatFixtureActivity `--es show files`, for the device check of the hand-over): fetches in
     *  place of the Mac, which a test account has none of. Always null in the app. */
    private val fetchInstead: (suspend (ChatFiles.Attachment, (File) -> Unit) -> File?)? = null,
) {
    private val _states = MutableStateFlow<Map<String, CardState>>(emptyMap())
    /** Each card's state, by file id (FileCardState). */
    val states: StateFlow<Map<String, CardState>> = _states
    private val _notes = MutableStateFlow<Map<String, String>>(emptyMap())
    /** The line under a card after an open that did not work (ChatFiles.failedLine or noAppLine). */
    val notes: StateFlow<Map<String, String>> = _notes

    /** Whether this phone opens [a] here at all (ChatFiles.opensHere: never a web page or markup
     *  file, an installer or certificate, a type the phone does not know, or a file over the cap). */
    fun opensHere(a: ChatFiles.Attachment): Boolean = ChatFiles.opensHere(a, PhoneMime)

    fun open(a: ChatFiles.Attachment) {
        if (!opensHere(a) || !ChatFiles.mayOpen(_states.value)) return
        // A scope already ended (the chat's account changed while it stayed on screen) would never run the open, and
        // the card would say Opening for good while dimming every other one (iteration 4 review).
        if (scope.coroutineContext[kotlinx.coroutines.Job]?.isActive == false) return
        set(a.id, CardState.LOADING, null)
        scope.launch {
            ChatFileOpen.run(
                fetch = { placed ->
                    withContext(Dispatchers.IO) { fetchInstead.let { if (it != null) it(a, placed) else fetch(a, placed) } }
                },
                hand = ::hand,
                stillCurrent = stillCurrent,
                foreground = foreground,
                discard = { f -> f.parentFile?.let(ChatFileStore::discard) },
                forgetOthers = { withContext(Dispatchers.IO) { ChatFileStore.forgetKeptBut(ChatFileStore.folder(context), keep = a.id) } },
                set = { state, note -> set(a.id, state, note) },
                failed = { Log.w(TAG, "a chat file could not be fetched", it) },
            )
        }
    }

    private fun set(id: String, state: CardState, note: String?) {
        _states.value = _states.value + (id to state)
        _notes.value = if (note == null) _notes.value - id else _notes.value + (id to note)
    }

    /** The file saved under its own folder, or null when it could not be fetched or the answer is not the file.
     *  [placed] hears the file the moment it is in the store, before this returns, so a chat closed in between still
     *  knows it is there and removes it. */
    private suspend fun fetch(a: ChatFiles.Attachment, placed: (File) -> Unit): File? {
        val request = ChatFiles.attachmentRequest(mac, a.url, cookie()) ?: return null
        return ChatFileFetch.into(
            request.url, request.headers, ChatFileStore.folder(context), a.id, ChatFiles.savedName(a.name, a.type, PhoneMime),
            PhoneMime, stillCurrent = { withContext(Dispatchers.Main) { stillCurrent() } }, placed = placed,
            failed = { Log.w(TAG, "a chat file could not be fetched", it) },
        )
    }

    /** Hands [file] to an app that opens its type (by its saved name, ChatFiles.intentType), never crashing the app:
     *  null when it went, else the card's line, the "no app" one only when no app answers, so another failure (the
     *  file gone, a path the provider does not share) offers a try again. Internal for ChatFileHandOverTest. */
    internal fun hand(file: File): String? = ChatFileHandOver.hand(context, file)
}

/** The hand-over [ChatFileOpener.hand] and a board download (kosmos#10666, shell/BoardDownloader) share. */
object ChatFileHandOver {
    fun hand(context: Context, file: File): String? = try {
        val uri = FileProvider.getUriForFile(context, context.getString(R.string.providerAuthority), file)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, ChatFiles.intentType(file.name, PhoneMime))
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(intent); null
    } catch (_: ActivityNotFoundException) {
        ChatFiles.noAppLine
    } catch (e: Exception) {
        Log.w(TAG, "a chat file could not be handed over", e)
        ChatFiles.failedLine
    }
}

/**
 * kosmos#8046 slice E1: one file fetched from the Mac into the store: the network half of [ChatFileOpener.open], with
 * nothing of Android in it, so ChatFileFetchTest runs it against a real local server.
 */
object ChatFileFetch {
    /**
     * GETs [url] with [headers] and, when the answer is the file, writes it into its own staging folder under [dir] and
     * moves it into [id]'s place as [name]. Null when the answer is not the file, it could not be fetched, or the
     * account changed ([stillCurrent] false before it is placed); [failed] hears why, unless it was only not the file.
     */
    suspend fun into(
        url: String, headers: Map<String, String>, dir: File, id: String, name: String, lookup: ChatFiles.MimeLookup,
        stillCurrent: suspend () -> Boolean, placed: (File) -> Unit = {}, failed: (Exception) -> Unit = {},
        cap: Long = ChatFiles.maxFileBytes,
    ): File? {
        val job = kotlin.coroutines.coroutineContext[kotlinx.coroutines.Job]
        // Written into its own staging folder and moved into place only once whole, so a fetch that fails
        // never touches a file already kept, the same file's earlier copy included.
        val staging = ChatFileStore.staging(dir, id)
        return try {
            val c = (URL(url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                instanceFollowRedirects = false
                connectTimeout = 15_000
                readTimeout = 60_000
                useCaches = false
                // The file as it is, not compressed, so the declared length is the file's own and the cap is checked
                // before a byte is read (a compressed answer would only meet the cap mid-download).
                setRequestProperty("Accept-Encoding", "identity")
                headers.forEach { (k, v) -> setRequestProperty(k, v) }
            }
            // A chat closed mid-read ends the connection at once, rather than when a stalled read times out: a
            // child of this fetch is cancelled the moment the chat's scope is, and its finally disconnects. (A completion
            // handler would wait for this blocking read to end first.)
            val stop = job?.let { parent ->
                // UNDISPATCHED: it is waiting before this returns, so a chat closed even now still disconnects.
                CoroutineScope(parent + Dispatchers.IO).launch(start = CoroutineStart.UNDISPATCHED) {
                    try { awaitCancellation() } finally { c.disconnect() }
                }
            }
            try {
                // A chat closed before this point: no connection is made at all.
                if (job?.isActive == false) return null
                // The gate's sign-in page can stand in for the file (Board.fileAnswerAccepted).
                val type = c.contentType.orEmpty()
                if (!ChatFiles.answerIsTheFile(c.responseCode, c.contentLengthLong, type, c.getHeaderField("Content-Disposition").orEmpty(), lookup, cap)) return null
                staging.mkdirs()
                c.inputStream.use { input ->
                    File(staging, name).outputStream().use { out ->
                        // The chat closed: the read stops rather than finishing a file nobody will see. Writing inside a
                        // folder does not touch its own time, which a sweep reads to tell a live download from an
                        // abandoned one, so it is kept fresh.
                        ChatFileStore.copyCapped(input, out, cap, stillWanted = { job?.isActive != false }) {
                            staging.setLastModified(System.currentTimeMillis())
                        }
                    }
                }
                // The account is checked before the file is put in place, as the iPhone checks its epoch
                // before it writes: placing clears every other kept file, which after a sign-in is the new account's.
                if (!stillCurrent()) throw IOException("the account changed")
                ChatFileStore.place(dir, id, name, staging).also(placed)
            } finally {
                stop?.cancel()
                c.disconnect()
            }
        } catch (e: CancellationException) {
            // The account check above suspends, so cancellation can arrive here: rethrown, its staging still cleared.
            staging.deleteRecursively()
            throw e
        } catch (e: Exception) {
            failed(e)
            staging.deleteRecursively()
            null
        }
    }
}

/**
 * kosmos#8046 slice E1: what a tap does once its card says Opening, in order, with each part handed in so
 * ChatFileOpenTest checks every branch: fetch, then (the chat still open and its account still the one signed in) hand
 * over, then clean up. A file is kept on the phone only once it was handed over.
 */
object ChatFileOpen {
    suspend fun run(
        fetch: suspend (placed: (File) -> Unit) -> File?,
        hand: (File) -> String?,
        stillCurrent: () -> Boolean,
        discard: (File) -> Unit,
        foreground: () -> Boolean = { true },
        forgetOthers: suspend () -> Unit,
        set: (CardState, String?) -> Unit,
        failed: (Exception) -> Unit = {},
    ) {
        // Kept in a var from inside the fetch, so a file that landed just as the chat closed is still known here and
        // removed.
        var landed: File? = null
        val file = try {
            fetch { landed = it }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            // Anything the fetch did not catch itself (its setup, the session's cookie) ends as a failed card, never
            // a crash or a card left on Opening, which would keep every other card from opening.
            failed(e)
            null
        } finally {
            if (!kotlin.coroutines.coroutineContext.isActive || !stillCurrent()) landed?.let(discard)
        }
        if (!stillCurrent()) { set(CardState.READY, null); return }
        if (file == null) { set(CardState.FAILED, ChatFiles.failedLine); return }
        // Left the app while it downloaded: Android 10 and later block the hand-over without a word, so the card
        // would say nothing and nothing would open. Not handed over, so not kept; the card offers a try again.
        if (!foreground()) { discard(file); set(CardState.FAILED, ChatFiles.failedLine); return }
        val note = hand(file)
        if (note == null) {
            // Only the file opened last is kept, and only once it is handed over: the accepted cost is that an app
            // still showing an earlier one loses it.
            set(CardState.READY, null)
            forgetOthers()
        } else {
            discard(file)
            set(CardState.FAILED, note)
        }
    }
}
