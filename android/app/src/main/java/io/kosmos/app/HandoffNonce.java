package io.kosmos.app;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.regex.Pattern;

/**
 * A random value that proves an intent came from this app, and its comparison. PushTapProof uses it
 * for notification taps. The name is from its first use, the sign-in page's hand-off to the old
 * browser-based app (#2854), which kosmos#11304 and kosmos#11310 removed.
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
