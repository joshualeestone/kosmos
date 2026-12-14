package io.kosmos.app

import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia
import io.kosmos.app.shell.FileChooserLogic
import io.kosmos.app.shell.FileChooserLogic.ANY
import io.kosmos.app.shell.FileChooserLogic.Media
import io.kosmos.app.shell.FileChooserLogic.Picker
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * kosmos#8046 slice 3 (attach): which picker a board `<input type=file>` opens. Plain JVM: FileChooserLogic has no
 * Android types. The first test runs the board's own file inputs (web/index.html: seven inputs, five accept
 * shapes, as of this commit; theBoardsInputsHaveNotChanged fails if they change), split on commas as Chromium's
 * FileChooserParams.getAcceptTypes hands them over. The rest pin each rule with a neighbour that must land on the
 * OTHER picker, so a rule that matched everything (or nothing) cannot pass.
 */
class FileChooserLogicTest {

    private fun pick(vararg accept: String?, multiple: Boolean = false) = FileChooserLogic.picker(accept.toList(), multiple)

    @Test fun theBoardsOwnInputs() {
        // d-attach-file / pj-attach-file: attach in a chat or a project, several files, no accept.
        assertEquals("chat attach: every file, several", Picker.Documents(listOf(ANY), multiple = true), pick("", multiple = true))
        // d-file / you-file: a picture.
        assertEquals("a picture: the photo picker, images", Picker.Photos(Media.IMAGES, null, multiple = false),
            pick("image/png", "image/jpeg", "image/webp", "image/gif"))
        // create-avatar.
        assertEquals("an avatar: the photo picker, images", Picker.Photos(Media.IMAGES, null, multiple = false),
            pick("image/png", "image/jpeg", "image/webp"))
        // import-file: an extension in the list, so unfiltered (what a phone reports for .md varies).
        assertEquals("instructions import: every file", Picker.Documents(listOf(ANY), multiple = false),
            pick(".md", "text/markdown", "text/plain"))
        // orgchart-file: extensions only.
        assertEquals("org chart: every file", Picker.Documents(listOf(ANY), multiple = false),
            pick(*".csv,.tsv,.xlsx,.xls,.numbers,.png,.jpg,.jpeg,.webp,.gif,.pdf,.pptx,.key".split(',').toTypedArray()))
    }

    /**
     * The accept values theBoardsOwnInputs runs, read from web/index.html itself, so a board input added or changed
     * fails here instead of leaving the first test pinning an old snapshot. It sees only `<input>` tags written in
     * the HTML, and reads an accept only in double quotes: a file input made in script (createElement, then
     * type = 'file'), an accept set from script, or a change to one written in single quotes (read as blank) would not trip it.
     */
    @Test fun theBoardsInputsHaveNotChanged() {
        var dir: java.io.File? = java.io.File("").absoluteFile
        while (dir != null && !java.io.File(dir, "web/index.html").isFile) dir = dir.parentFile
        val html = java.io.File(requireNotNull(dir) { "web/index.html not found above the test's folder" }, "web/index.html").readText()
        val inputs = Regex("<input\\b[^>]*\\btype\\s*=\\s*[\"']?file\\b[^>]*>", RegexOption.IGNORE_CASE).findAll(html).map { it.value }.toList()
        val accepts = inputs.map {
            val accept = Regex("\\baccept=\"([^\"]*)\"").find(it)?.groupValues?.get(1) ?: ""
            accept + if (Regex("\\smultiple(?=[\\s/>=])").containsMatchIn(it)) " multiple" else ""
        }.sorted()
        assertEquals(
            "the board's file inputs changed: update theBoardsOwnInputs and this list together",
            listOf(
                " multiple", " multiple",
                ".csv,.tsv,.xlsx,.xls,.numbers,.png,.jpg,.jpeg,.webp,.gif,.pdf,.pptx,.key",
                ".md,text/markdown,text/plain",
                "image/png,image/jpeg,image/webp",
                "image/png,image/jpeg,image/webp,image/gif",
                "image/png,image/jpeg,image/webp,image/gif",
            ),
            accepts,
        )
    }

    @Test fun theWebViewsOwnParams() {
        // The modes are the platform's: pinned to android.webkit's compile-time constants.
        assertEquals(android.webkit.WebChromeClient.FileChooserParams.MODE_OPEN, FileChooserLogic.MODE_OPEN)
        assertEquals(android.webkit.WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE, FileChooserLogic.MODE_OPEN_MULTIPLE)
        // Chat attach as the WebView hands it over: no accept (one blank entry), several files.
        assertEquals(Picker.Documents(listOf(ANY), true), FileChooserLogic.pickerFor(arrayOf(""), FileChooserLogic.MODE_OPEN_MULTIPLE))
        assertEquals(Picker.Documents(listOf(ANY), false), FileChooserLogic.pickerFor(arrayOf(""), FileChooserLogic.MODE_OPEN))
        assertEquals(Picker.Photos(Media.IMAGES, null, false),
            FileChooserLogic.pickerFor(arrayOf("image/png", "image/jpeg"), FileChooserLogic.MODE_OPEN))
        assertEquals(Picker.Documents(listOf(ANY), false), FileChooserLogic.pickerFor(null, FileChooserLogic.MODE_OPEN))
        // Any mode other than several files (a folder, a save) picks one.
        val openFolder = 2 // FileChooserParams.MODE_OPEN_FOLDER, which the platform keeps hidden
        assertFalse(FileChooserLogic.pickerFor(arrayOf(""), openFolder).multiple)
    }

    @Test fun aTypeThePhotoPickerDoesNotShowGoesToDocuments() {
        // An SVG is a picture the photo picker does not index: an empty photo picker would be a dead end.
        assertEquals(Picker.Documents(listOf("image/svg+xml"), false), pick("image/svg+xml"))
        // One such type in a list takes the whole list to the documents, filtered to it.
        assertEquals(Picker.Documents(listOf("image/png", "image/svg+xml"), true), pick("image/png,image/svg+xml", multiple = true))
        // Its neighbours: a known photo type, and a wildcard, stay in the photo picker.
        assertEquals(Picker.Photos(Media.IMAGES, "image/heic", false), pick("image/heic"))
        assertEquals(Picker.Photos(Media.VIDEOS, null, false), pick("video/*"))
        // A spelling Android never reports is mapped first: it narrows to the real type, not an empty filter.
        assertEquals(Picker.Photos(Media.IMAGES, "image/jpeg", false), pick("image/jpg"))
        assertEquals(Picker.Photos(Media.IMAGES, "image/png", false), pick("image/x-png, image/png"))
        assertEquals(Picker.Photos(Media.VIDEOS, "video/quicktime", false), pick("video/mov"))
        // Every type the board's own picture inputs use is one the photo picker shows.
        listOf("image/png", "image/jpeg", "image/webp", "image/gif").forEach { assertTrue(it, it in FileChooserLogic.PHOTO_TYPES) }
    }

    /**
     * A token's parameters are dropped before anything else reads it: kept, the filter would match no file. Whether
     * the WebView ever hands such a token over is reasoned, not measured (the HTML spec allows none); this pins the
     * shell's answer if it does.
     */
    @Test fun aTokensParametersAreDropped() {
        // Every case is checked and every miss reported, so a control sees each line, not only the first to fail.
        val cases = listOf(
            "image/png;foo=bar" to Picker.Photos(Media.IMAGES, "image/png", false),
            "text/plain; charset=utf-8" to Picker.Documents(listOf("text/plain"), false),
            // Stripped before the alias map, so an alias with parameters still narrows to the reported type.
            "image/jpg;q=1" to Picker.Photos(Media.IMAGES, "image/jpeg", false),
            // A parameter with no type leaves a blank, which is dropped: no accept, every file.
            ";charset=x" to Picker.Documents(listOf(ANY), false),
            // The same blank beside a real type: only the strip drops it, so the type still narrows the picker.
            "image/png, ;charset=x" to Picker.Photos(Media.IMAGES, "image/png", false),
            // A quoted comma inside a parameter is not parsed: its stray piece is no media type, so every file.
            "text/plain;x=\"a,b\"" to Picker.Documents(listOf(ANY), false),
        )
        val missed = cases.map { (accept, want) -> Triple(accept, want, pick(accept)) }
            .filter { (_, want, got) -> got != want }.map { (accept, want, got) -> "$accept: wanted $want, got $got" }
        assertEquals("", missed.joinToString("\n"))
    }

    @Test fun noAcceptIsEveryFile() {
        assertEquals(Picker.Documents(listOf(ANY), false), FileChooserLogic.picker(null, false))
        assertEquals(Picker.Documents(listOf(ANY), false), FileChooserLogic.picker(emptyList(), false))
        assertEquals(Picker.Documents(listOf(ANY), false), pick(""))
        assertEquals(Picker.Documents(listOf(ANY), false), pick(null))
        assertEquals("blanks and stray commas", Picker.Documents(listOf(ANY), false), pick(" , ,", ""))
    }

    @Test fun imagesOpenThePhotoPicker() {
        assertEquals(Picker.Photos(Media.IMAGES, null, false), pick("image/*"))
        assertEquals("one exact type narrows it", Picker.Photos(Media.IMAGES, "image/png", false), pick("image/png"))
        assertEquals("a wildcard beside an exact type is all images", Picker.Photos(Media.IMAGES, null, false), pick("image/*,image/png"))
        assertEquals("several entries, as the WebView may split them", Picker.Photos(Media.IMAGES, null, false), pick("image/png", "image/jpeg"))
        assertEquals("case and spaces", Picker.Photos(Media.IMAGES, "image/png", false), pick("  IMAGE/PNG "))
        assertEquals("a repeat is one type", Picker.Photos(Media.IMAGES, "image/png", false), pick("image/png,image/png"))
        // Neighbours: one non-image type, or one extension, moves the same list to the document picker.
        assertEquals(Picker.Documents(listOf("image/png", "application/pdf"), false), pick("image/png,application/pdf"))
        assertEquals(Picker.Documents(listOf(ANY), false), pick("image/png,.heic"))
    }

    @Test fun videosAndBoth() {
        assertEquals(Picker.Photos(Media.VIDEOS, null, false), pick("video/*"))
        assertEquals(Picker.Photos(Media.VIDEOS, "video/mp4", false), pick("video/mp4"))
        assertEquals(Picker.Photos(Media.IMAGES_AND_VIDEOS, null, false), pick("image/*,video/*"))
        assertEquals("an exact type of each is still both kinds", Picker.Photos(Media.IMAGES_AND_VIDEOS, null, false), pick("image/png,video/mp4"))
        assertEquals("audio is not the photo picker's", Picker.Documents(listOf("audio/*"), false), pick("audio/*"))
    }

    @Test fun documentsKeepTheirMediaTypes() {
        assertEquals(Picker.Documents(listOf("application/pdf"), false), pick("application/pdf"))
        assertEquals(Picker.Documents(listOf("text/plain", "text/csv"), true), pick("text/plain, text/csv", multiple = true))
        assertEquals("an explicit every-file wins over the rest", Picker.Documents(listOf(ANY), false), pick("text/plain,*/*"))
        assertEquals("every-file beside images is not the photo picker", Picker.Documents(listOf(ANY), false), pick("image/*,*/*"))
    }

    @Test fun multipleCarriesThrough() {
        assertTrue(pick("image/*", multiple = true).multiple)
        assertFalse(pick("image/*", multiple = false).multiple)
        assertTrue(pick("application/pdf", multiple = true).multiple)
        assertFalse(pick("application/pdf", multiple = false).multiple)
    }

    @Test fun aCallbackThatRefusesItsAnswerBreaksNothing() {
        // A page whose WebView is gone may throw on its answer: the refusal is dropped, and the next chooser still waits.
        val refusals = mutableListOf<String?>()
        val one = FileChooserLogic.OneAnswer<String> { refusals.add(it.message) }
        val got = mutableListOf<String?>()
        one.begin { throw IllegalStateException("gone") }
        one.begin { got.add(it) }
        assertTrue(one.isWaiting)
        one.answer(null)
        assertEquals(listOf<String?>(null), got)
        // show() over a refusing earlier callback still opens and returns true.
        one.begin { throw IllegalStateException("gone") }
        val opened = mutableListOf<Picker>()
        assertTrue(FileChooserLogic.show(one, Picker.Documents(listOf(ANY), false), { got.add(it) }) { opened.add(it) })
        assertEquals(1, opened.size)
        // The new chooser is the one left waiting, and each refusal was reported, not lost.
        assertTrue(one.isWaiting)
        one.answer("a.pdf")
        assertEquals(listOf<String?>(null, "a.pdf"), got)
        assertEquals(listOf<String?>("gone", "gone"), refusals)
    }

    @Test fun everyChooserIsAnsweredExactlyOnce() {
        val got = mutableListOf<String>()
        val one = FileChooserLogic.OneAnswer<String>()
        assertFalse(one.isWaiting)
        one.answer("stray") // nothing waiting: dropped, not delivered anywhere
        assertEquals(emptyList<String>(), got)

        one.begin { got.add("first:$it") }
        assertTrue(one.isWaiting)
        one.answer("a.png")
        one.answer("again") // already answered: no second call
        assertEquals(listOf("first:a.png"), got)
        assertFalse(one.isWaiting)

        // A cancel is an answer of null, so the next tap still works.
        one.begin { got.add("second:$it") }
        one.answer(null)
        assertEquals("second:null", got.last())

        // A new chooser while one is unanswered answers the old one with null first.
        one.begin { got.add("third:$it") }
        one.begin { got.add("fourth:$it") }
        assertEquals("third:null", got.last())
        one.answer("b.pdf")
        assertEquals("fourth:b.pdf", got.last())
    }

    @Test fun showKeepsTheChooserContract() {
        val got = mutableListOf<String?>()
        val pending = FileChooserLogic.OneAnswer<String>()
        val photos = Picker.Photos(Media.IMAGES, null, false)

        val opened = mutableListOf<Picker>()
        assertTrue("a picker that opens: true", FileChooserLogic.show(pending, photos, { got.add(it) }) { opened.add(it) })
        assertEquals("the picker asked for is the one opened", listOf<Picker>(photos), opened)
        assertTrue(pending.isWaiting)
        pending.answer("a.png")
        assertEquals(listOf<String?>("a.png"), got)

        // A picker that cannot open: still true, the page is answered null at once, and only once.
        got.clear()
        assertTrue(FileChooserLogic.show(pending, photos, { got.add(it) }) { throw IllegalStateException("no app") })
        assertEquals(listOf<String?>(null), got)
        assertFalse(pending.isWaiting)
        pending.answer("late")
        assertEquals(listOf<String?>(null), got)
        got.clear()

        // Still usable afterwards: the next tap opens and answers.
        assertTrue(FileChooserLogic.show(pending, photos, { got.add(it) }) {})
        pending.answer(null)
        assertEquals(listOf<String?>(null), got)
    }

    @Test fun eachPickerReachesItsOwnLauncher() {
        val calls = mutableListOf<String>()
        val launchers = io.kosmos.app.shell.Launchers(
            photo = { calls.add("photo:" + describe(it.mediaType)) },
            photos = { calls.add("photos:" + describe(it.mediaType)) },
            document = { calls.add("document:" + it.joinToString(",")) },
            documents = { calls.add("documents:" + it.joinToString(",")) },
        )
        launchers.open(Picker.Photos(Media.IMAGES, null, false))
        launchers.open(Picker.Photos(Media.IMAGES, null, true))
        launchers.open(Picker.Photos(Media.VIDEOS, null, false))
        launchers.open(Picker.Photos(Media.IMAGES_AND_VIDEOS, null, true))
        launchers.open(Picker.Photos(Media.IMAGES, "image/png", false))
        launchers.open(Picker.Photos(Media.IMAGES, "image/png", true))
        launchers.open(Picker.Documents(listOf("application/pdf"), false))
        launchers.open(Picker.Documents(listOf(ANY), false))
        launchers.open(Picker.Documents(listOf("text/plain", "text/csv"), true))
        assertEquals(
            listOf(
                "photo:images", "photos:images", "photo:videos", "photos:both", "photo:exact image/png",
                "photos:exact image/png", "document:application/pdf",
                "document:*/*", "documents:text/plain,text/csv",
            ),
            calls,
        )
    }

    private fun describe(t: PickVisualMedia.VisualMediaType): String =
        when (t) {
            PickVisualMedia.ImageOnly -> "images"
            PickVisualMedia.VideoOnly -> "videos"
            PickVisualMedia.ImageAndVideo -> "both"
            is PickVisualMedia.SingleMimeType -> "exact " + t.mimeType
            else -> error("an unexpected VisualMediaType: $t")
        }

    @Test fun whatCountsAsAMediaType() {
        assertTrue(FileChooserLogic.isMediaType("image/png"))
        assertTrue(FileChooserLogic.isMediaType("*/*"))
        assertFalse(FileChooserLogic.isMediaType(".png"))
        assertFalse(FileChooserLogic.isMediaType("png"))
        assertFalse(FileChooserLogic.isMediaType("image/"))
        assertFalse(FileChooserLogic.isMediaType("/png"))
        assertFalse(FileChooserLogic.isMediaType("image/png/x"))
        assertFalse("a wildcard type with an exact subtype is malformed (as a filter it would match nothing)",
            FileChooserLogic.isMediaType("*/png"))
        assertEquals(Picker.Documents(listOf(ANY), false), pick("*/png"))
        // A malformed token is treated like an extension: unfiltered, never a filter that matches nothing.
        assertEquals(Picker.Documents(listOf(ANY), false), pick("image/"))
        assertEquals("one malformed token among good ones", Picker.Documents(listOf(ANY), false), pick("image/png", "image/"))
    }

    @Test fun nothingChosenIsNull() {
        assertEquals(null, FileChooserLogic.chosen(emptyList<String>()))
        assertEquals(null, FileChooserLogic.chosen<String>(null))
        assertEquals(listOf("a"), FileChooserLogic.chosen(listOf("a")))
        assertEquals(listOf("a", "b"), FileChooserLogic.chosen(listOf("a", "b")))
    }
}
