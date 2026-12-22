package io.kosmos.app.shell

import android.content.Context
import android.util.Log
import android.webkit.CookieManager
import android.widget.Toast
import io.kosmos.app.board.Agents
import io.kosmos.app.board.Board
import io.kosmos.app.board.ChatFiles.CardState
import io.kosmos.app.chat.ChatFileFetch
import io.kosmos.app.chat.ChatFileHandOver
import io.kosmos.app.chat.ChatFileOpen
import io.kosmos.app.chat.ChatFileStore
import io.kosmos.app.chat.PhoneMime
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

private const val TAG = "KosmosBoardDownload"

/**
 * kosmos#10666: a board page's download (the WebView's DownloadListener), fetched through the computer's own session
 * and handed to an app on the phone, the way a native chat file is (ChatFileOpener). Which downloads it takes and the
 * name it saves them under are BoardDownload's (unit-tested); this is cookie, network and intent wiring.
 *
 * Rejected: DownloadManager (it would hand the session cookie to a system service and write to shared Downloads), and
 * opening the address in the phone's browser (the browser holds no session for the computer, so it gets the sign-in
 * page). The session cookie goes only to the computer that set it, the origin of the page the WebView shows.
 *
 * [scope] is the board host's own (rememberCoroutineScope). Main thread only: [start] is called from the WebView.
 */
class BoardDownloader(
    private val context: Context,
    /** The coordinator's host (R.string.hostName): a page there is not a computer, so it downloads nothing here. */
    private val coordinatorHost: String,
    private val scope: CoroutineScope,
    /** Whether the app is on screen: Android 10 and later refuse to start another app's screen from the background. */
    private val foreground: () -> Boolean,
    /** The board's session now: a download started under one session is neither placed nor handed over under another
     *  (a Kosmos+ page signing in as another account keeps this board, and this scope, alive). */
    private val session: () -> String?,
    private val say: (String) -> Unit = { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() },
) {
    /** One download at a time. */
    private var busy = false

    /** The WebView's onDownloadStart: [contentLength] is its answer's length, or -1 when it did not say. */
    fun start(url: String, disposition: String?, mimetype: String?, contentLength: Long, pageUrl: String?) {
        val target = BoardDownload.target(url, pageUrl, coordinatorHost) ?: run { say(BoardDownload.notHereLine); return }
        if (!scope.isActive) return
        if (busy) { say(BoardDownload.busyLine); return }
        val prepared = BoardDownload.prepare(url, disposition, mimetype, contentLength, PhoneMime)
        prepared.refusal?.let { say(it); return }
        val name = prepared.name
        busy = true
        say(BoardDownload.startedLine)
        var fetched = false
        var onScreen = true   // the answer ChatFileOpen.run acted on, read once, before the hand-over
        val startedUnder = session()
        val current = { scope.isActive && session() == startedUnder }
        scope.launch {
            try {
                ChatFileOpen.run(
                    fetch = { placed -> withContext(Dispatchers.IO) { fetch(target, name, placed, current) }?.also { fetched = true } },
                    hand = { ChatFileHandOver.hand(context, it) },
                    stillCurrent = current,
                    discard = { f -> f.parentFile?.let(ChatFileStore::discard) },
                    foreground = { foreground().also { onScreen = it } },
                    forgetOthers = { withContext(Dispatchers.IO) { ChatFileStore.forgetKeptBut(ChatFileStore.folder(context), keep = KEPT_ID) } },
                    set = { state, note -> if (state == CardState.FAILED) say(BoardDownload.failedSaid(note, fetched, onScreen)) },
                    failed = { Log.w(TAG, "a board download could not be fetched", it) },
                )
            } finally {
                busy = false
            }
        }
    }

    private suspend fun fetch(target: BoardDownload.Target, name: String, placed: (File) -> Unit, current: () -> Boolean): File? {
        // Only the blocking cookie read is in the runCatching, so cancellation is never what it catches.
        val cookie = runCatching { Agents.macCookie(CookieManager.getInstance().getCookie(target.origin)) }.getOrNull()
        val request = Board.macRequest(target.origin, "GET", target.path.removePrefix("/"), cookie, accept = "*/*") ?: return null
        return ChatFileFetch.into(
            request.url, request.headers, ChatFileStore.folder(context), KEPT_ID, name, PhoneMime,
            stillCurrent = { withContext(Dispatchers.Main) { current() } }, placed = placed,
            failed = { Log.w(TAG, "a board download could not be fetched", it) },
        )
    }

    private companion object {
        /** Its folder under chatfiles/: only the file opened last is kept, a board download or a chat file alike. */
        const val KEPT_ID = "board-download"
    }
}
