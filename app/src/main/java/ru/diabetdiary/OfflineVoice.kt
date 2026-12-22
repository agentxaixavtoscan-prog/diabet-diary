package ru.diabetdiary

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import org.json.JSONObject
import org.vosk.Model
import org.vosk.Recognizer
import org.vosk.android.StorageService
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

/**
 * Independent on-device Russian recognizer. Audio never leaves AudioRecord/Vosk.
 * Each session owns its recorder; microphone/recognizer cleanup completes before
 * its final callback, and cancelled sessions cannot deliver stale results.
 */
internal class OfflineVoice(private val context: Context) {
    interface Listener {
        fun status(state: String)
        fun partial(text: String)
        fun result(choices: List<String>)
        fun error(message: String)
    }
    private class Session {
        // 0 = recording/loading; 1 = finish using final result; 2 = discard.
        val action = AtomicInteger(0)
    }
    private val main = Handler(Looper.getMainLooper())
    private val work = Executors.newSingleThreadExecutor()
    private var active: Session? = null // UI thread only
    private var model: Model? = null // worker only
    private var closed = false // UI thread only

    fun isActive() = active != null

    fun start(listener: Listener) {
        if (closed) return
        cancel()
        val session = Session()
        active = session
        listener.status("loading")
        work.execute { recognize(session, listener) }
    }

    fun stop() {
        active?.action?.compareAndSet(0, 1)
    }

    fun cancel() {
        active?.action?.set(2)
        active = null
    }

    fun close() {
        cancel()
        closed = true
        // All recording tasks complete on this executor before freeing the model.
        work.execute { runCatching { model?.close() }; model = null }
        work.shutdown()
    }

    private fun post(session: Session, finish: Boolean = false, action: () -> Unit) {
        main.post callback@{
            if (closed || active !== session || session.action.get() == 2) return@callback
            if (finish) active = null
            action()
        }
    }

    private fun choices(json: String): List<String> {
        val obj = JSONObject(json)
        val array = obj.optJSONArray("alternatives")
        if (array != null) return (0 until minOf(array.length(), 5)).mapNotNull {
            array.optJSONObject(it)?.optString("text")?.trim()?.takeIf(String::isNotBlank)
        }.distinct()
        return listOfNotNull(obj.optString("text").trim().takeIf(String::isNotBlank))
    }

    @SuppressLint("MissingPermission")
    private fun recognize(session: Session, listener: Listener) {
        var recorder: AudioRecord? = null
        var recognizer: Recognizer? = null
        var finalChoices = emptyList<String>()
        var failure: String? = null
        try {
            val localModel = model ?: Model(StorageService.sync(context, "vosk-ru", "diary-voice-model")).also { model = it }
            if (session.action.get() != 0) return
            val engine = Recognizer(localModel, 16000f).also { recognizer = it }
            engine.setMaxAlternatives(5)
            val audio = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, 16000,
                AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT,
                maxOf(8192, AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO,
                    AudioFormat.ENCODING_PCM_16BIT) * 2)).also { recorder = it }
            require(audio.state == AudioRecord.STATE_INITIALIZED)
            if (session.action.get() != 0) return
            audio.startRecording()
            require(audio.recordingState == AudioRecord.RECORDSTATE_RECORDING)
            post(session) { listener.status("listening") }
            val buffer = ShortArray(1600)
            val start = SystemClock.elapsedRealtime()
            var lastPartial = ""
            var lastSpeechAt = -1L
            while (session.action.get() == 0 && SystemClock.elapsedRealtime() - start < 30000L) {
                val n = audio.read(buffer, 0, buffer.size, AudioRecord.READ_NON_BLOCKING)
                if (n < 0) error("audio read")
                if (n == 0) { Thread.sleep(20); continue }
                if (engine.acceptWaveForm(buffer, n)) {
                    val result = choices(engine.result)
                    if (result.isNotEmpty()) { finalChoices = result; break }
                } else {
                    val partial = JSONObject(engine.partialResult).optString("partial").trim()
                    if (partial.isNotEmpty() && partial != lastPartial) {
                        lastPartial = partial
                        lastSpeechAt = SystemClock.elapsedRealtime()
                        post(session) { listener.partial(partial) }
                    }
                }
                // No beginning of recognized speech: return to the dialogue.
                if (lastSpeechAt < 0L && SystemClock.elapsedRealtime() - start > 8000L) break
            }
            if (session.action.get() != 2 && finalChoices.isEmpty()) finalChoices = choices(engine.finalResult)
        } catch (e: Exception) {
            failure = "Локальное распознавание недоступно. Проверь микрофон и повтори команду."
        } catch (e: LinkageError) {
            failure = "Локальный голосовой движок недоступен на этом телефоне."
        } finally {
            runCatching { recorder?.stop() }
            runCatching { recorder?.release() }
            runCatching { recognizer?.close() }
            post(session, true) {
                when {
                    failure != null -> listener.error(failure)
                    finalChoices.isEmpty() -> listener.error("Не расслышал. Нажми микрофон ещё раз.")
                    else -> listener.result(finalChoices)
                }
            }
        }
    }
}
