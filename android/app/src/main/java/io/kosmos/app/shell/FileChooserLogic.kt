package io.kosmos.app.shell

/**
 * kosmos#8046 slice 3 (attach): which system picker a board `<input type=file>` opens inside the app.
 *
 * The WebView hands the shell the input's `accept` list and whether it takes several files
 * (WebChromeClient.onShowFileChooser); this object turns those into one [Picker], with no Android types so it is
 * unit-tested on the JVM. BoardChromeClient.kt is the thin wiring that runs the picker and answers the page.
 *
 * Rules, each pinned in FileChooserLogicTest (what the board then does with a file, below, is read from its code):
 *  - An accept made only of image and video MEDIA types opens the photo picker: images only, videos only, or both.
 *    One exact image type (`image/png`) narrows it to that type; several exact image types open it for all images,
 *    since the photo picker takes one type or a whole kind, never a list. A picture the board can draw is re-encoded
 *    to PNG when cropped (cropFinish) and a GIF is saved as it is (the save takes GIF), so either is fine; one it
 *    cannot draw (HEIC is the real case) reaches store.saveAvatar as it is, which reads the bytes and refuses it with a
 *    sentence (weakest part).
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

    /** The photo picker's kinds. Images and videos together are a whole-kind choice: exact types of each are not kept. */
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
     * The exact types sent to the photo picker: the photos and videos a phone camera or a web page commonly makes.
     * Reasoned from what the picker shows, not measured on a device, so the list is kept to types it plainly holds: a
     * type left off only costs the person the filtered document picker, while a type it does not index would open a
     * picker with nothing to choose (an SVG, say), the same dead end as a filter that hides the right file. A wildcard
     * (any image, any video) is always the photo picker.
     */
    internal val PHOTO_TYPES = setOf(
        "image/jpeg", "image/png", "image/gif", "image/webp", "image/heic", "image/heif",
        "video/mp4", "video/3gpp", "video/webm", "video/quicktime",
    )

    private fun inPhotoPicker(token: String) = token == "image/*" || token == "video/*" || token in PHOTO_TYPES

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
        if (images.size + videos.size == tokens.size && tokens.all { inPhotoPicker(it) }) {
            return when {
                videos.isEmpty() -> Picker.Photos(Media.IMAGES, images.singleOrNull()?.takeUnless { it == "image/*" }, multiple)
                images.isEmpty() -> Picker.Photos(Media.VIDEOS, videos.singleOrNull()?.takeUnless { it == "video/*" }, multiple)
                else -> Picker.Photos(Media.IMAGES_AND_VIDEOS, null, multiple)
            }
        }
        return Picker.Documents(if (ANY in tokens) listOf(ANY) else tokens, multiple)
    }

    /**
     * Spellings a page may write that Android never reports, mapped to the type it does report, so a filter on one is
     * not a filter that matches nothing.
     */
    internal val ALIASES = mapOf(
        "image/jpg" to "image/jpeg", "image/pjpeg" to "image/jpeg", "image/x-png" to "image/png",
        "video/mov" to "video/quicktime",
    )

    /**
     * The accept list split, parameters dropped (`text/plain;charset=utf-8` is `text/plain`: a filter keeping them
     * would match no file; a quoted comma inside a parameter is not handled, and its stray piece opens the unfiltered
     * picker), trimmed, lower-cased, aliases mapped and de-duplicated, blanks dropped, in order given.
     */
    fun tokens(acceptTypes: List<String?>?): List<String> =
        (acceptTypes ?: emptyList())
            .flatMap { (it ?: "").split(',') }
            .map { it.substringBefore(';').trim().lowercase() }
            .filter { it.isNotEmpty() }
            .map { ALIASES[it] ?: it }
            .distinct()

    /**
     * The one page callback waiting on a picker. The WebView offers no further chooser until the last one is answered,
     * so every path answers exactly once: the picker's result, null on a cancel, null when a newer chooser replaces an
     * unanswered one, and null when no picker could open ([show]). A result that arrives with nothing waiting (the
     * activity was recreated mid-pick) is dropped. It assumes one picker open at a time, which holds because the picker
     * covers the WebView: a second chooser begun while one picker is still open would take that picker's late result.
     * Main thread only, as the WebView's callbacks and activity results both arrive there.
     */
    class OneAnswer<T>(private val refused: (RuntimeException) -> Unit = {}) {
        private var waiting: ((T?) -> Unit)? = null

        internal val isWaiting: Boolean get() = waiting != null

        /** Holds [callback] as the one waiting, first answering an earlier unanswered one with null. */
        fun begin(callback: (T?) -> Unit) {
            answer(null)
            waiting = callback
        }

        /** Answers the waiting callback once with [value] (null for nothing chosen); a no-op with none waiting. */
        fun answer(value: T?) {
            val cb = waiting ?: return
            waiting = null
            // A callback whose WebView is already gone may refuse the answer; that refusal goes to [refused] (the wiring
            // logs it) and no further, so neither a new chooser (begin) nor a dispose can be broken by an earlier page.
            try { cb(value) } catch (e: RuntimeException) { refused(e) }
        }
    }

    /**
     * Opens [picker] for a chooser whose page answer is [answer], through [open], and always returns true:
     * onShowFileChooser's "true" promises the callback is called, and it is, exactly once. When [open] throws (no app
     * answers the intent, or the launcher is not registered) the page is answered null at once. Returning false instead
     * would leave settling the chooser to the WebView's default handling, which is reasoned but not measured, and a
     * second answer after it would be refused.
     */
    fun <T> show(pending: OneAnswer<T>, picker: Picker, answer: (T?) -> Unit, open: (Picker) -> Unit): Boolean {
        // begin() answers any earlier callback; OneAnswer.answer drops a refusal from it, so this cannot throw.
        pending.begin(answer)
        try {
            open(picker)
        } catch (e: RuntimeException) {
            pending.answer(null)
        }
        return true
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
