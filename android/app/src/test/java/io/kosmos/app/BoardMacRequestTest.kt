package io.kosmos.app

import io.kosmos.app.board.Agents
import io.kosmos.app.board.Board
import io.kosmos.app.board.Chat
import io.kosmos.app.board.Rooms
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * kosmos#10064: one builder for every request the app sends to a Mac with its gate session (Board.macHeaders and
 * Board.macRequest). The values are written out here, not read back from the builder, so a change to the shared
 * headers turns this red rather than moving every caller with it.
 */
class BoardMacRequestTest {
    private val mac = "https://studio.kosmosplus.com/"
    private val cookieLine = "${Board.macCookieName}=abc123"

    @Test fun theThreeHeadersInOrder() {
        val h = Board.macHeaders("abc123")!!
        assertEquals(listOf("Accept", "Sec-Fetch-Site", "Cookie"), h.keys.toList())
        assertEquals(listOf("application/json", "same-origin", cookieLine), h.values.toList())
        assertEquals("json adds the content type last", listOf("Accept", "Sec-Fetch-Site", "Cookie", "Content-Type"),
            Board.macHeaders("abc123", json = true)!!.keys.toList())
        assertEquals("application/json", Board.macHeaders("abc123", json = true)!!["Content-Type"])
        assertEquals("image/*", Board.macHeaders("abc123", accept = "image/*")!!["Accept"])
    }

    @Test fun noUsableSessionSendsNothing() {
        assertNull(Board.macHeaders(null))
        assertNull(Board.macHeaders(""))
        assertNull("a value that would break the Cookie line", Board.macHeaders("a;b"))
        assertNull(Board.macRequest(mac, "GET", "api/status", "a b"))
    }

    @Test fun theRequestKeepsMethodPathAndBody() {
        val r = Board.macRequest("https://studio.kosmosplus.com//", "POST", "api/project/p/room", "abc123", mapOf("text" to "hi"))!!
        assertEquals("POST", r.method)
        assertEquals("every trailing slash on the Mac dropped, one between", "https://studio.kosmosplus.com/api/project/p/room", r.url)
        assertEquals(mapOf("text" to "hi"), r.body)
        assertEquals(Board.macHeaders("abc123"), r.headers)
    }

    @Test fun agentsRoomsAndChatAllSendTheSharedHeaders() {
        val shared = Board.macHeaders("abc123")
        assertEquals(shared, Agents.statusRequest(mac, "abc123")!!.headers)
        assertEquals(Board.macHeaders("abc123", accept = "image/*"), Agents.avatarRequest(mac, "scorpion", "abc123")!!.headers)
        assertEquals(shared, Rooms.projectsRequest(mac, "abc123")!!.headers)
        assertEquals(shared, Rooms.seenRequest(mac, "p", "abc123")!!.headers)
        assertEquals(shared, Chat.threadRequest(mac, "scorpion", "abc123")!!.headers)
        assertEquals(Board.macHeaders("abc123", json = true), Chat.seenRequest(mac, "scorpion", "abc123")!!.headers)
    }
}
