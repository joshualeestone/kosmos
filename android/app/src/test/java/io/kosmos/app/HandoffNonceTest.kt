package io.kosmos.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The random value behind a notification tap's proof (PushTapProof): its shape, and that only an equal one matches. */
class HandoffNonceTest {
    private val n = "0123456789abcdef0123456789abcdef"

    @Test fun aFreshOneIs32HexAndMatchesOnlyItself() {
        val a = HandoffNonce.fresh()
        assertTrue(a, a.matches(Regex("[0-9a-f]{32}")))
        assertTrue(HandoffNonce.matches(a, a))
        assertFalse(HandoffNonce.matches(a, HandoffNonce.fresh()))
    }

    @Test fun aMissingOrMisshapenOneNeverMatches() {
        for (bad in listOf(null, "", n.uppercase(), n + "0", n.dropLast(1), "g".repeat(32))) {
            assertFalse("given $bad", HandoffNonce.matches(n, bad))
            assertFalse("issued $bad", HandoffNonce.matches(bad, n))
            assertFalse("both $bad", HandoffNonce.matches(bad, bad))
        }
    }
}
