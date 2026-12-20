package io.kosmos.app.board

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch

/**
 * kosmos#11478: one composer's /giphy preview (the desktop's gifPreviewOpen), for one agent's chat or one project's room.
 * It runs the Gifs steps (unit-tested) against the board and holds what the screen draws; the screen only draws it and
 * forwards the three presses. Nothing about it is stored on the Mac until Send copies the GIF.
 *
 * Main thread only, as the chat's poller: [scope] is the screen's (closing the chat or the room ends a search or a
 * picture on its way, and the preview with it). [ask] and [fetch] do their own blocking work off the main thread.
 */
class GifPreviewer<T>(
    private val mac: String,
    private val scope: Gifs.Scope,
    private val owner: String,
    private val cookie: suspend () -> String?,
    private val ask: suspend (BoardRequest) -> BoardReply,
    private val fetch: suspend (BoardRequest) -> BoardBytes,
    /** The picture's bytes as the screen draws them; null (or a throw) when they will not decode. */
    private val decode: suspend (ByteArray) -> T?,
    private val runIn: CoroutineScope,
) {
    /** The preview and its picture, once decoded (null before then, and for a GIF that did not load). */
    data class Shown<T>(val preview: Gifs.Preview, val picture: T? = null)

    private val _state = MutableStateFlow<Shown<T>?>(null)
    val state: StateFlow<Shown<T>?> = _state

    private var job: Job? = null

    /**
     * Opens (or replaces: one preview per composer, as on desktop) the preview for [words] and searches. false, with the
     * open preview saying so, while Send is copying: replacing it then would leave the copy stored with nothing sent, so
     * the caller keeps the typed command in the box.
     */
    fun open(words: String): Boolean {
        if (_state.value?.preview?.sending == true) { say(Gifs.sendingWait); return false }
        job?.cancel()
        _state.value = Shown(Gifs.Preview(words))
        look(0)
        return true
    }

    fun shuffle() {
        val p = _state.value?.preview ?: return
        if (!p.shuffleOn) return
        look(Gifs.shuffleOffset(p))
    }

    /**
     * Cancel: the preview goes, unless Send is copying (the copy would be left stored with nothing sent), where it says
     * so and stays. true when it went.
     */
    fun cancel(): Boolean {
        val s = _state.value ?: return true
        if (s.preview.sending) { say(Gifs.sendingWait); return false }
        close()
        return true
    }

    /** Gone whatever it was doing: the person left this conversation. */
    fun close() {
        job?.cancel(); job = null
        _state.value = null
    }

    private fun say(line: String) {
        val s = _state.value ?: return
        _state.value = s.copy(preview = s.preview.copy(line = line))
    }

    private fun look(offset: Int) {
        job?.cancel()
        val opened = _state.value ?: return
        _state.value = Shown(Gifs.asking(opened.preview), opened.picture)
        job = runIn.launch {
            val words = opened.preview.words
            val found = try {
                val request = Gifs.searchRequest(mac, cookie(), words, offset)
                if (request == null) Gifs.Found.Refused(Gifs.searchFailed)
                else ask(request).let { Gifs.searchAnswer(it.status, it.body) }
            } catch (e: CancellationException) { throw e } catch (_: Exception) { Gifs.Found.Refused(Gifs.searchFailed) }
            val now = _state.value ?: return@launch
            val next = Gifs.answered(now.preview, offset, found)
            // A new GIF drops the old picture at once: the screen never shows one picture under another's Send.
            _state.value = Shown(next, if (found is Gifs.Found.Shown) null else now.picture)
            if (found is Gifs.Found.Shown) picture(found.gif)
        }
    }

    private suspend fun picture(gif: Gifs.Gif) {
        val drawn: T? = try {
            val request = Gifs.pictureRequest(mac, cookie(), gif.previewSrc)
            val got = request?.let { fetch(it) }
            if (got != null && Gifs.pictureOk(got.status, got.contentType, got.bytes)) decode(got.bytes!!) else null
        } catch (e: CancellationException) { throw e } catch (_: Exception) { null } catch (_: OutOfMemoryError) { null }
        val now = _state.value ?: return
        _state.value = Shown(Gifs.pictured(now.preview, gif, drawn != null), drawn.takeIf { now.preview.gif == gif } ?: now.picture)
    }

    /**
     * Send: copies the GIF into the conversation's attachments, then hands the copy to [post] (the composer's own send,
     * which shows it like any message the person sends) and closes. [blocked] is asked before the copy and again after
     * it: true keeps the preview, with its copy, to send again. [post] answers at once: null when the composer took it,
     * or the line saying why not (Gifs.chatRefusal, Gifs.roomRefusal), which keeps the preview and its copy, so a GIF
     * is never dropped with nothing said.
     */
    fun send(blocked: () -> Boolean, post: (attachment: String, text: String) -> String?) {
        val start = _state.value ?: return
        val p = start.preview
        val gif = p.gif ?: return
        if (!p.sendOn) return
        if (blocked()) { say(Gifs.stillSending); return }
        job?.cancel()
        job = runIn.launch {
            var copy = p.copied
            if (copy == null) {
                _state.value = start.copy(preview = p.copy(busy = true, sending = true, line = Gifs.sending))
                val answer = try {
                    val request = Gifs.copyRequest(mac, cookie(), scope, owner, gif.sendUrl, p.words, gif.user)
                    if (request == null) Gifs.Copied.Refused(Gifs.sendFailed)
                    else ask(request).let { Gifs.copyAnswer(it.status, it.body) }
                } catch (e: CancellationException) { throw e } catch (_: Exception) { Gifs.Copied.Refused(Gifs.sendFailed) }
                val now = _state.value ?: return@launch
                when (answer) {
                    is Gifs.Copied.Refused -> {
                        _state.value = now.copy(preview = now.preview.copy(busy = false, sending = false, line = answer.line))
                        return@launch
                    }
                    is Gifs.Copied.Kept -> copy = answer
                }
                _state.value = now.copy(preview = now.preview.copy(sending = false, copied = copy))
            }
            val kept = copy ?: return@launch
            val refused = if (blocked()) Gifs.stillSending else post(kept.attachment, kept.text)
            if (refused != null) {
                val now = _state.value ?: return@launch
                _state.value = now.copy(preview = now.preview.copy(busy = false, copied = kept, line = refused))
                return@launch
            }
            _state.value = null
            job = null
        }
    }
}
