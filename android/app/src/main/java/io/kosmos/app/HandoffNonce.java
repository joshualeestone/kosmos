package io.kosmos.app;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.regex.Pattern;

/**
 * The value that ties an "open this address" intent to this app's own sign-in page (#2854).
 *
 * The old TWA launcher (removed in kosmos#11304) put a fresh one in the fragment of the URL it
 * launched the sign-in page with, and kept it. Only that page ever saw it, so an intent that
 * carries the kept value back came from the page this app opened, and only then does
 * OpenAddressActivity trust the address full screen. PushTapProof uses the same check for
 * notification taps.
 */
final class HandoffNonce {

    // 128 random bits as 32 lowercase hex characters.
    private static final Pattern SHAPE = Pattern.compile("[0-9a-f]{32}");
    private static final SecureRandom RANDOM = new SecureRandom();

    private HandoffNonce() {}

    static String fresh() {
        byte[] b = new byte[16];
        RANDOM.nextBytes(b);
        StringBuilder sb = new StringBuilder(32);
        for (byte x : b) sb.append(String.format("%02x", x & 0xff));
        return sb.toString();
    }

    /** True only for two well-formed, equal nonces; compared in constant time. */
    static boolean matches(String issued, String given) {
        if (issued == null || given == null) return false;
        if (!SHAPE.matcher(issued).matches() || !SHAPE.matcher(given).matches()) return false;
        return MessageDigest.isEqual(issued.getBytes(StandardCharsets.US_ASCII),
                given.getBytes(StandardCharsets.US_ASCII));
    }
}
