package io.kosmos.app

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
 * Android types. The first test runs the board's own five file inputs (web/index.html) as they reach the shell; the
 * rest pin each rule with a neighbour that must land on the OTHER picker, so a rule that matched everything (or
 * nothing) cannot pass.
 */
class FileChooserLogicTest {

    private fun pick(vararg accept: String?, multiple: Boolean = false) = FileChooserLogic.picker(accept.toList(), multiple)

    @Test fun theBoardsOwnInputs() {
        // d-attach-file / pj-attach-file: attach in a chat or a project, several files, no accept.
        assertEquals("chat attach: every file, several", Picker.Documents(listOf(ANY), multiple = true), pick("", multiple = true))
        // d-file / you-file: a picture.
        assertEquals("a picture: the photo picker, images", Picker.Photos(Media.IMAGES, null, multiple = false),
            pick("image/png,image/jpeg,image/webp,image/gif"))
        // create-avatar.
        assertEquals("an avatar: the photo picker, images", Picker.Photos(Media.IMAGES, null, multiple = false),
            pick("image/png,image/jpeg,image/webp"))
        // import-file: an extension in the list, so unfiltered (what a phone reports for .md varies).
        assertEquals("instructions import: every file", Picker.Documents(listOf(ANY), multiple = false),
            pick(".md,text/markdown,text/plain"))
        // orgchart-file: extensions only.
        assertEquals("org chart: every file", Picker.Documents(listOf(ANY), multiple = false),
            pick(".csv,.tsv,.xlsx,.xls,.numbers,.png,.jpg,.jpeg,.webp,.gif,.pdf,.pptx,.key"))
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

        // A picker that could not open: abandoned, never called (the WebView takes a false return as the answer).
        val before = got.size
        one.begin { got.add("fifth:$it") }
        one.abandon()
        one.answer("late")
        assertFalse(one.isWaiting)
        assertEquals(before, got.size)
    }

    @Test fun whatCountsAsAMediaType() {
        assertTrue(FileChooserLogic.isMediaType("image/png"))
        assertTrue(FileChooserLogic.isMediaType("*/*"))
        assertFalse(FileChooserLogic.isMediaType(".png"))
        assertFalse(FileChooserLogic.isMediaType("png"))
        assertFalse(FileChooserLogic.isMediaType("image/"))
        assertFalse(FileChooserLogic.isMediaType("/png"))
        assertFalse(FileChooserLogic.isMediaType("image/png/x"))
        // A malformed token is treated like an extension: unfiltered, never a filter that matches nothing.
        assertEquals(Picker.Documents(listOf(ANY), false), pick("image/"))
    }
}
