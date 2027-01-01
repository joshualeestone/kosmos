package io.kosmos.app.chat

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * kosmos#12088: a chat bubble draws its shape with its background and is never clipped to it. A clip to the bubble's
 * shape (uneven corners when it draws its tail) missed touches deep in a tall message, so a link there could not be
 * tapped and TalkBack could not focus it by touch. The touch itself is measured on an emulator by
 * android/evidence/deeptouch-12088/run.sh; this suite has no device, so it reads the source.
 */
class ChatBubbleTouchTest {

    @Test fun theBubbleDrawsItsShapeAndIsNotClippedToIt() {
        val b = bubble(chatScreen())
        assertTrue("the frame draws the bubble's colour in its shape",
            b.contains(".background(if (mine) p.personBubble else p.agentBubble, shape)"))
        // The usual ways Compose clips to a shape or to bounds (a caller's `actions` are not read here): a clip to the tail's shape misses deep touches.
        for (clip in listOf(".clip(", "clipToBounds", "graphicsLayer", "Surface(", "shadow(")) {
            assertFalse("Bubble does not clip (found $clip)", b.contains(clip))
        }
    }

    /** Bubble, from its `private fun Bubble(` to the next top-level declaration. */
    private fun bubble(src: String): String {
        val start = src.indexOf("private fun Bubble(")
        assertTrue("ChatScreen.kt has Bubble", start >= 0)
        val end = Regex("\n(private |internal |public )?(fun|val|object|class) ").find(src, start + 1)?.range?.first ?: src.length
        assertTrue("Bubble has a body", end - start > 500)
        return src.substring(start, end)
    }

    private fun chatScreen(): String {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            for (f in listOf(File(dir, SCREEN), File(dir, "android/app/$SCREEN"), File(dir, "app/$SCREEN"))) if (f.isFile) return f.readText()
            dir = dir.parentFile
        }
        error("no $SCREEN above ${System.getProperty("user.dir")}")
    }

    companion object {
        const val SCREEN = "src/main/java/io/kosmos/app/chat/ChatScreen.kt"
    }
}
