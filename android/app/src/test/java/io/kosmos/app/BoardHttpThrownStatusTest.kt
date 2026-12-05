package io.kosmos.app

import io.kosmos.app.board.UrlBoardNet
import org.junit.Assert.assertEquals
import org.junit.Test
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
}
