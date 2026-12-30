package dev.rune.android

import android.app.Activity
import android.content.res.Configuration
import android.graphics.Color
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import android.view.View
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.io.File
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg
class Question {
    lateinit var name: String
    var value: String? = null
}

private const val STORE = "AndroidKeyStore"
private const val ALIAS = "dev.rune.android"
private const val CIPHER = "AES/GCM/NoPadding"
private const val NONCE_BYTES = 12
private const val TAG_BITS = 128

/**
 * The file holds a nonce and the encrypted text. The key stays in the Keystore, so the file is worth
 * nothing on another phone, and it is left out of backups.
 */
@TauriPlugin
class KeysPlugin(private val activity: Activity) : Plugin(activity) {
    /**
     * The app draws behind the clock and the buttons of the system. The page hears of a notch only, and
     * not of the buttons, so the window keeps clear of all of them itself, and of the keyboard.
     */
    override fun load(webView: WebView) {
        super.load(webView)
        activity.runOnUiThread {
            val content = activity.findViewById<View>(android.R.id.content)
            // Black or white, like Rune itself. The system chose the colour of its clock by the same rule.
            val mode = activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            val night = mode == Configuration.UI_MODE_NIGHT_YES
            content.setBackgroundColor(if (night) Color.BLACK else Color.WHITE)
            ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
                val taken = insets.getInsets(
                    WindowInsetsCompat.Type.systemBars() or
                        WindowInsetsCompat.Type.displayCutout() or
                        WindowInsetsCompat.Type.ime(),
                )
                view.setPadding(taken.left, taken.top, taken.right, taken.bottom)
                WindowInsetsCompat.CONSUMED
            }
            ViewCompat.requestApplyInsets(content)
        }
    }

    @Command
    fun get(invoke: Invoke) {
        val name = invoke.parseArgs(Question::class.java).name
        val answer = JSObject()
        val file = place(name)
        if (file.baseFile.exists()) {
            try {
                answer.put("value", decrypt(name, file.readFully()))
            } catch (_: GeneralSecurityException) {
                // The key is gone or the file is damaged: as if nothing had been kept.
            }
        }
        invoke.resolve(answer)
    }

    @Command
    fun set(invoke: Invoke) {
        val question = invoke.parseArgs(Question::class.java)
        val bytes = encrypt(question.name, question.value ?: "")
        val file = place(question.name)
        file.baseFile.parentFile?.mkdirs()
        val out = file.startWrite()
        try {
            out.write(bytes)
            file.finishWrite(out)
        } catch (error: Exception) {
            file.failWrite(out)
            throw error
        }
        invoke.resolve(JSObject())
    }

    @Command
    fun delete(invoke: Invoke) {
        place(invoke.parseArgs(Question::class.java).name).delete()
        invoke.resolve(JSObject())
    }

    private fun place(name: String): AtomicFile {
        require(name.isNotEmpty() && name.all { it in 'a'..'z' || it == '-' }) { "bad name" }
        return AtomicFile(File(File(activity.noBackupFilesDir, "keys"), name))
    }

    private fun kept(): SecretKey? {
        val store = KeyStore.getInstance(STORE)
        store.load(null)
        return store.getKey(ALIAS, null) as? SecretKey
    }

    private fun made(): SecretKey {
        val maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE)
        val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        maker.init(
            KeyGenParameterSpec.Builder(ALIAS, purposes)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return maker.generateKey()
    }

    /** The name is part of what is checked, so one secret cannot be passed off as another. */
    private fun encrypt(name: String, text: String): ByteArray {
        val cipher = Cipher.getInstance(CIPHER)
        // The Keystore chooses a fresh nonce each time.
        cipher.init(Cipher.ENCRYPT_MODE, kept() ?: made())
        cipher.updateAAD(name.toByteArray())
        val hidden = cipher.doFinal(text.toByteArray())
        check(cipher.iv.size == NONCE_BYTES) { "unexpected nonce" }
        return cipher.iv + hidden
    }

    private fun decrypt(name: String, bytes: ByteArray): String? {
        val key = kept()
        if (key == null || bytes.size <= NONCE_BYTES) return null
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(TAG_BITS, bytes, 0, NONCE_BYTES))
        cipher.updateAAD(name.toByteArray())
        return String(cipher.doFinal(bytes, NONCE_BYTES, bytes.size - NONCE_BYTES))
    }
}
