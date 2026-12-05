package io.kosmos.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#8046 text size, review 9: content in its own window (Dialog, Popup, DropdownMenu, ModalBottomSheet) does not
 * get the root's LocalDensity, so the app's text size does not reach it unless the content is wrapped in
 * AppTextSizeScope. Any source file that opens one must also use AppTextSizeScope.
 */
class TextSizeScopeGuardTest {
    private val opens = Regex("""\b(Dialog|AlertDialog|BasicAlertDialog|DatePickerDialog|TimePickerDialog|Popup|DropdownMenu|ExposedDropdownMenu|ModalBottomSheet)\s*\(""")

    private fun srcMain(): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            File(dir, "src/main/java").takeIf { it.isDirectory }?.let { return it }
            File(dir, "android/app/src/main/java").takeIf { it.isDirectory }?.let { return it }
            dir = dir.parentFile
        }
        error("no android/app/src/main/java above ${System.getProperty("user.dir")}")
    }

    fun unwrapped(files: Map<String, String>): List<String> = files.filter { (_, text) ->
        val code = text.lines().filterNot { it.trimStart().startsWith("//") || it.trimStart().startsWith("*") }.joinToString("\n")
        // One wrap per window: a file that mentions the wrapper (or defines it) does not pass a second, unwrapped one.
        opens.findAll(code).count() > Regex("""AppTextSizeScope\s*\{""").findAll(code).count()
    }.keys.sorted()

    @Test fun everyWindowOfItsOwnIsWrapped() {
        val files = srcMain().walkTopDown().filter { it.extension == "kt" }.associate { it.path to it.readText() }
        assertTrue("found the sources", files.size > 10)
        assertEquals("open a Dialog/Popup/menu/sheet only inside AppTextSizeScope", emptyList<String>(), unwrapped(files))
    }

    /** Review 10: nothing else fails if the root stops providing the app's density, so pin it here (and in the
     *  sheets' scope). Compose's own density (appDensity), since drawn text converts sp that way whatever is given. */
    @Test fun theRootProvidesTheAppsDensity() {
        val panel = srcMain().walkTopDown().first { it.name == "TextSizePanel.kt" }.readText()
        val root = panel.substringAfter("fun AppTextSize(").substringBefore("\n}\n")
        assertTrue(root, root.contains("LocalDensity provides appDensity(density, state.factor)"))
        val scope = panel.substringAfter("fun AppTextSizeScope(").substringBefore("\n}\n")
        assertTrue(scope, scope.contains("LocalDensity provides appDensity(density, factor)"))
    }

    /** Review of the follow-up: the preview's message takes its size from boardSp (the board's linear size through
     *  the font table); a plain sp would drift above 100%, and the size test cannot see which call the bubble makes. */
    @Test fun thePreviewBubbleTakesTheBoardsSize() {
        val panel = srcMain().walkTopDown().first { it.name == "TextSizePanel.kt" }.readText()
        val bubble = panel.substringAfter("private fun Bubble(").substringBefore("\n}\n")
        assertTrue(bubble, bubble.contains("fontSize = boardSp(TextSizeLogic.messageSize)"))
        assertTrue(bubble, bubble.contains("lineHeight = boardSp(TextSizeLogic.messageLeading)"))
        assertTrue("boardSp is the tested boardSpOf", panel.contains("internal fun boardSp(sp: Double): TextUnit = LocalDensity.current.boardSpOf(sp)"))
    }

    @Test fun theGuardCanFail() {
        assertEquals(listOf("d.kt"), unwrapped(mapOf("d.kt" to "DatePickerDialog(onDismissRequest = {}) {}")))
        assertEquals(listOf("a.kt"), unwrapped(mapOf("a.kt" to "AlertDialog(onDismissRequest = {}) { Text(\"x\") }")))
        assertEquals(emptyList<String>(), unwrapped(mapOf("b.kt" to "Dialog(onDismissRequest = {}) { AppTextSizeScope { Text(\"x\") } }")))
        assertEquals("one wrap does not cover two windows", listOf("e.kt"), unwrapped(mapOf("e.kt" to
            "fun AppTextSizeScope(content: () -> Unit) {}\nPopup() { AppTextSizeScope { } }\nDialog(onDismissRequest = {}) { }")))
        assertEquals("a comment is not a call", emptyList<String>(), unwrapped(mapOf("c.kt" to "// a Popup( here is only words")))
    }
}
