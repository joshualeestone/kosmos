package io.kosmos.app.signin

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * kosmos#8046 slice 1 (board client): the hardware-backed device key, the real implementation of
 * [SignIn.DeviceKey]. ISOLATED in its own file (Liu Kang 2026-11-06) so the signing material reviews on its
 * own; the sign-in flow depends only on the interface. The iOS analog is the Secure Enclave key.
 *
 * The private key is generated in the platform AndroidKeyStore (EC P-256, sign-only, SHA-256) and never
 * leaves it; only [spki] (the public key as SPKI DER) and signatures come out. The DER-to-raw conversion is
 * the same [EcdsaSig] the device proof is pinned on against the coordinator's WebCrypto vector, so the bytes
 * this emits match what [SoftwareDeviceKey] emits in the tests.
 *
 * Android-only: not exercised by the JVM unit tests (it needs the Keystore). The build compiles it; it is
 * verified on a device, and it is in scope for the /challenge-loop on the whole branch before the PR.
 */
class KeystoreDeviceKey private constructor(
    private val privateKey: PrivateKey,
    override val spki: ByteArray,
) : SignIn.DeviceKey {

    override fun sign(message: ByteArray): ByteArray {
        val sig = Signature.getInstance("SHA256withECDSA")
        sig.initSign(privateKey)
        sig.update(message)
        return EcdsaSig.derToRaw(sig.sign())
    }

    companion object {
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val ALIAS = "kosmos_device_v1"

        /**
         * Drops the kept key (m733, as iOS forgetDeviceKey): a review sign-in's session is a device the server made,
         * never this key, so a key from an earlier code sign-in must not be proved under it. The next code sign-in
         * makes a new one. A failure leaves the key as it was.
         */
        fun forget() {
            try {
                KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }.deleteEntry(ALIAS)
            } catch (_: Exception) {
            }
        }

        /**
         * The kept key, never a new one (as iOS keptDeviceKey): the gates are shown only a key this phone signed in
         * with. null when there is none (a review sign-in dropped it) or it cannot be read now; the gate is then asked
         * with the token alone, as the gate page does.
         */
        fun kept(): KeystoreDeviceKey? {
            // Read twice: the Keystore fails a read for a moment around boot (as orCreate). Never made, never dropped.
            repeat(2) { attempt ->
                try {
                    val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
                    val e = ks.getEntry(ALIAS, null) as? KeyStore.PrivateKeyEntry ?: return null
                    return KeystoreDeviceKey(e.privateKey, e.certificate.publicKey.encoded)
                } catch (_: Exception) {
                    if (attempt == 0) Thread.sleep(300)
                }
            }
            return null
        }

        /** The device's key, generated on first use and reused after. */
        fun orCreate(): KeystoreDeviceKey {
            val ks = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            // A kept entry that can no longer be read (a restore, an OS update) is dropped and made again, rather than
            // failing every sign-in from then on. Only after a second failed read: the Keystore also fails a read for a
            // moment around boot, and dropping a good key then would make this phone a new device mid sign-in.
            val kept = try {
                ks.getEntry(ALIAS, null) as? KeyStore.PrivateKeyEntry
            } catch (_: java.security.GeneralSecurityException) {
                Thread.sleep(300)
                try {
                    ks.getEntry(ALIAS, null) as? KeyStore.PrivateKeyEntry
                } catch (_: java.security.GeneralSecurityException) {
                    ks.deleteEntry(ALIAS)
                    null
                }
            }
            val entry = kept ?: generate(ks)
            return KeystoreDeviceKey(entry.privateKey, entry.certificate.publicKey.encoded)
        }

        private fun generate(ks: KeyStore): KeyStore.PrivateKeyEntry {
            val kpg = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
            kpg.initialize(
                KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .build()
            )
            kpg.generateKeyPair()
            return ks.getEntry(ALIAS, null) as KeyStore.PrivateKeyEntry
        }
    }
}
