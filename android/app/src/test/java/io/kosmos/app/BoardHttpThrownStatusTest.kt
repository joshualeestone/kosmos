package io.kosmos.app

import io.kosmos.app.board.UrlBoardNet
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.IOException

/**
 * kosmos#8046 slice 2, review 5: the status UrlBoardNet gives a thrown IOException, shared by send and fetchBytes. A 401
 * with no WWW-Authenticate is thrown on some Android versions and is still a 401; anything else is no answer (0).
 */
class BoardHttpThrownStatusTest {

    private val net = UrlBoardNet()

    @Test fun aChallengeless401IsStillA401() {
        assertEquals(401, net.thrownStatus(IOException("No authentication challenges found")))
        assertEquals(401, net.thrownStatus(IOException("no Authentication Challenge received")))
    }

    @Test fun anyOtherIOExceptionIsNoAnswer() {
        assertEquals("CONTROL: a reset is no answer", 0, net.thrownStatus(IOException("Connection reset")))
        assertEquals(0, net.thrownStatus(IOException()))
    }

    // review 6: send caps a JSON body as fetchBytes caps a picture (the shared readCapped).
    @Test fun aBodyOverTheCapIsNotRead() {
        val at = ByteArray(40_000) { 1 }
        assertArrayEquals("at the cap: read whole", at, net.readCapped(ByteArrayInputStream(at), 40_000))
        assertNull("one byte over: refused", net.readCapped(ByteArrayInputStream(ByteArray(40_001)), 40_000))
        assertEquals(5 * 1024 * 1024, UrlBoardNet.maxBodyBytes)
    }
}
