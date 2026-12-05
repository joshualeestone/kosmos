package io.kosmos.app.shell

/**
 * kosmos#8046 slice 3 (attach): which system picker a board `<input type=file>` opens inside the app.
 *
 * The WebView hands the shell the input's `accept` list and whether it takes several files
 * (WebChromeClient.onShowFileChooser); this object turns those into one [Picker], with no Android types so it is
 * unit-tested on the JVM. BoardFileChooser is the thin wiring that runs the picker and answers the page.
 *
 * Rules, each pinned in FileChooserLogicTest:
 *  - An accept made only of image and video MEDIA types opens the photo picker: images only, videos only, or both.
 *    One exact image type (`image/png`) narrows it to that type; several exact image types open it for all images,
 *    since the photo picker takes one type or a whole kind, never a list. A picture the board can draw is re-encoded
 *    to PNG when cropped (cropFinish), so an unlisted but drawable type is fine; one it cannot draw (HEIC is the real
 *    case) reaches store.saveAvatar as it is, which reads the bytes and refuses it with a sentence (weakest part).
 *  - Anything else opens the system document picker, with the accept's media types as its filter.
 *  - A file EXTENSION in the accept (`.md`, `.numbers`) opens the document picker unfiltered (all files): what type a
 *    phone's storage reports for such files varies by app and maker, and a filter that hides the right file is a dead
 *    end, while a wrong file picked can be seen and picked again (the instructions import shows the file's text before
 *    anything is brought in; nothing refuses it by type). A desktop browser makes the same trade, since accept is only
 *    a default filter there. An empty accept is unfiltered too. Chat attach (no accept) therefore opens the document
 *    picker, whose photo roots still reach the person's pictures.
 *  - `multiple` picks the several-files form of the same picker.
 *
 * Weakest part, named: the several-exact-image-types case (the board's picture inputs) lets the person choose an image
 * the board cannot draw, such as HEIC, and learn only on saving that it is refused (the page itself does not
 * check the type). Rejected alternative: the document picker filtered to the exact list, which honours it precisely
 * but takes a person choosing a photo away from their photos. What would change it: a picture input whose save does
 * not refuse an unlisted type, or evidence that people hit the refusal often.
 */
object FileChooserLogic {

    /** The photo picker's kinds, mirroring ActivityResultContracts.PickVisualMedia's VisualMediaType. */
    enum class Media { IMAGES, VIDEOS, IMAGES_AND_VIDEOS }

    sealed class Picker {
        abstract val multiple: Boolean

        /** The photo picker. [exactType] narrows it to one media type (PickVisualMedia.SingleMimeType), else [media]. */
        data class Photos(val media: Media, val exactType: String?, override val multiple: Boolean) : Picker()

        /** The system document picker (OpenDocument / OpenMultipleDocuments), filtered to [mimeTypes]. */
        data class Documents(val mimeTypes: List<String>, override val multiple: Boolean) : Picker()
    }

    /** Every file: the document picker's unfiltered filter. */
    const val ANY = "*/*"

    /**
     * WebChromeClient.FileChooserParams' modes, declared here so this file stays Android-free (as ShellLoad does for
     * WebViewClient's error codes); FileChooserLogicTest pins them to the platform's values.
     */
    const val MODE_OPEN = 0
    const val MODE_OPEN_MULTIPLE = 1

    /** The picker for the WebView's own FileChooserParams values: its accept types, and its mode. */
    fun pickerFor(acceptTypes: Array<out String?>?, mode: Int): Picker = picker(acceptTypes?.toList(), mode == MODE_OPEN_MULTIPLE)

    /**
     * The picker for an input with [acceptTypes] (FileChooserParams.acceptTypes: one entry per accept attribute, each
     * possibly a comma-separated list, possibly blank) that does or does not take [multiple] files.
     */
    fun picker(acceptTypes: List<String?>?, multiple: Boolean): Picker {
        val tokens = tokens(acceptTypes)
        if (tokens.isEmpty() || tokens.any { !isMediaType(it) }) return Picker.Documents(listOf(ANY), multiple)

        val images = tokens.filter { it.startsWith("image/") }
        val videos = tokens.filter { it.startsWith("video/") }
        if (images.size + videos.size == tokens.size) {
            return when {
                videos.isEmpty() -> Picker.Photos(Media.IMAGES, images.singleOrNull()?.takeUnless { it == "image/*" }, multiple)
                images.isEmpty() -> Picker.Photos(Media.VIDEOS, videos.singleOrNull()?.takeUnless { it == "video/*" }, multiple)
                else -> Picker.Photos(Media.IMAGES_AND_VIDEOS, null, multiple)
            }
        }
        return Picker.Documents(if (ANY in tokens) listOf(ANY) else tokens, multiple)
    }

    /** The accept list split, trimmed, lower-cased and de-duplicated, blanks dropped, in the order given. */
    fun tokens(acceptTypes: List<String?>?): List<String> =
        (acceptTypes ?: emptyList())
            .flatMap { (it ?: "").split(',') }
            .map { it.trim().lowercase() }
            .filter { it.isNotEmpty() }
            .distinct()

    /**
     * The one page callback waiting on a picker. The WebView offers no further chooser until the last one is answered,
     * so every path answers exactly once: the picker's result, null on a cancel, null when a newer chooser replaces an
     * unanswered one, and, when the picker could not be opened, no call at all ([abandon]): the WebView answers null itself after a false
     * return. A result that arrives with nothing
     * waiting (the activity was recreated mid-pick) is dropped.
     */
    class OneAnswer<T> {
        private var waiting: ((T?) -> Unit)? = null

        val isWaiting: Boolean get() = waiting != null

        /** Holds [callback] as the one waiting, first answering an earlier unanswered one with null. */
        fun begin(callback: (T?) -> Unit) {
            answer(null)
            waiting = callback
        }

        /** Answers the waiting callback once with [value] (null for nothing chosen); a no-op with none waiting. */
        fun answer(value: T?) {
            val cb = waiting ?: return
            waiting = null
            cb(value)
        }

        /**
         * Drops the waiting callback WITHOUT calling it: for when onShowFileChooser returns false, after which the
         * WebView itself treats the chooser as cancelled and a call would be a second answer.
         */
        fun abandon() { waiting = null }
    }

    /**
     * Opens [picker] for a chooser whose page answer is [answer], through [open], keeping onShowFileChooser's contract:
     * true means a picker opened and [answer] will be called exactly once; false means none opened and [answer] is never
     * called. That the WebView then settles the page's chooser itself is reasoned from its documented contract ("false
     * to use the default handling", whose default here is no chooser), not measured on a device. [open] throws when no
     * picker can open (no app answers the intent, or the launcher is not registered).
     */
    fun <T> show(pending: OneAnswer<T>, picker: Picker, answer: (T?) -> Unit, open: (Picker) -> Unit): Boolean {
        pending.begin(answer)
        return try {
            open(picker)
            true
        } catch (e: RuntimeException) {
            pending.abandon()
            false
        }
    }

    /**
     * A `type/subtype` media type, its subtype possibly a wildcard. A wildcard TYPE is one only as the every-file
     * filter itself; with an exact subtype (a wildcard type over png) it is malformed, since as a filter it would likely
     * match nothing. A `.ext` extension or anything malformed is not one, and opens the unfiltered picker.
     */
    fun isMediaType(token: String): Boolean {
        val slash = token.indexOf('/')
        if (slash <= 0 || slash >= token.length - 1 || token.indexOf('/', slash + 1) >= 0 || token.startsWith(".")) return false
        return token.substring(0, slash) != "*" || token == ANY
    }

    /** A picker's result as the page's answer: nothing chosen (an empty list, a cancel) is null, never an empty list. */
    fun <T> chosen(items: List<T>?): List<T>? = items?.takeIf { it.isNotEmpty() }
}
