package io.kosmos.app

import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import io.kosmos.app.chat.ChatOnScreen
import io.kosmos.app.push.PushLogic
import io.kosmos.app.push.PushNotices
import java.time.Duration
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf

/** kosmos#8046 slice F: the chat composed for real sets the chat on screen, and clears it as it goes. */
@RunWith(RobolectricTestRunner::class)
class ChatOnScreenTest {
    private val mona = PushLogic.OpenChat("studio.kosmosplus.com", "mona")
    private fun frames() = shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))

    @After fun reset() { PushNotices.chatOnScreen = null }

    @Test fun aChatInFrontIsOnScreenUntilItGoes() {
        PushNotices.chatOnScreen = null
        var shown by mutableStateOf(true)
        val c = Robolectric.buildActivity(ComponentActivity::class.java).setup()
        c.get().setContent { if (shown) ChatOnScreen("https://studio.kosmosplus.com/", "mona") }
        frames()
        assertEquals(mona, PushNotices.chatOnScreen)
        c.pause().stop(); frames()
        assertNull("the app in the background: not on screen (a data push arrives there too)", PushNotices.chatOnScreen)
        c.start().resume(); frames()
        assertEquals("back in front", mona, PushNotices.chatOnScreen)
        shown = false; frames()
        assertNull("closed", PushNotices.chatOnScreen)
    }

    @Test fun aChatSwitchLeavesTheNewChats() {
        val dana = PushLogic.OpenChat("studio.kosmosplus.com", "dana")
        var session by mutableStateOf("mona")
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        activity.setContent { ChatOnScreen("https://studio.kosmosplus.com/", session) }
        frames()
        assertEquals(mona, PushNotices.chatOnScreen)
        session = "dana"; frames()
        assertEquals(dana, PushNotices.chatOnScreen)
    }

    /** The clear is only its own: a value set by anything else while the chat shows survives the chat going. */
    @Test fun aClosingChatLeavesAnotherChatsValue() {
        val other = PushLogic.OpenChat("home.kosmosplus.com", "dana")
        var shown by mutableStateOf(true)
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().get()
        activity.setContent { if (shown) ChatOnScreen("https://studio.kosmosplus.com/", "mona") }
        frames()
        assertEquals(mona, PushNotices.chatOnScreen)
        PushNotices.chatOnScreen = other
        shown = false; frames()
        assertEquals(other, PushNotices.chatOnScreen)
    }
}
