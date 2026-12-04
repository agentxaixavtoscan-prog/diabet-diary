package ru.diabetdiary

import android.Manifest
import android.app.Activity
import android.app.DownloadManager
import android.content.BroadcastReceiver
import android.content.ContentValues
import android.content.Context
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.provider.MediaStore
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.concurrent.thread

class MainActivity : Activity() {

    private lateinit var web: WebView
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var pendingListen = false
    private var downloadId = -1L
    private val repo = "agentxaixavtoscan-prog/diabet-diary"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = WebViewClient()
        web.webChromeClient = WebChromeClient()
        web.addJavascriptInterface(Bridge(), "Android")

        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts?.language = Locale("ru", "RU")
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        js("window.onTtsDone && window.onTtsDone()")
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        js("window.onTtsDone && window.onTtsDone()")
                    }
                })
                ttsReady = true
            }
        }

        val dlFilter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        val dlReceiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context?, intent: Intent?) {
                val id = intent?.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L) ?: -1L
                if (id != downloadId) return
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val uri = dm.getUriForDownloadedFile(id) ?: return
                val inst = Intent(Intent.ACTION_VIEW)
                inst.setDataAndType(uri, "application/vnd.android.package-archive")
                inst.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(inst)
            }
        }
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(dlReceiver, dlFilter, Context.RECEIVER_EXPORTED)
        } else {
            registerReceiver(dlReceiver, dlFilter)
        }

        web.loadUrl("file:///android_asset/index.html")
    }

    override fun onDestroy() {
        recognizer?.destroy()
        tts?.shutdown()
        super.onDestroy()
    }

    private fun js(code: String) {
        runOnUiThread { web.evaluateJavascript(code, null) }
    }

    private fun toast(msg: String) {
        runOnUiThread { Toast.makeText(this, msg, Toast.LENGTH_LONG).show() }
    }

    private fun startSpeech() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingListen = true
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
            return
        }
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            js("window.onSpeechError && window.onSpeechError('Нет сервиса распознавания речи (нужно приложение Google)')")
            return
        }
        recognizer?.destroy()
        val r = SpeechRecognizer.createSpeechRecognizer(this)
        recognizer = r
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                js("window.onSpeechState && window.onSpeechState('listening')")
            }

            override fun onBeginningOfSpeech() {}
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                js("window.onSpeechState && window.onSpeechState('idle')")
            }

            override fun onError(error: Int) {
                js("window.onSpeechState && window.onSpeechState('idle')")
                val msg = when (error) {
                    SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                        "Не расслышал. Нажми микрофон ещё раз."
                    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                        "Нет сети для распознавания речи."
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ->
                        "Нет доступа к микрофону."
                    else -> "Ошибка распознавания ($error)."
                }
                js("window.onSpeechError && window.onSpeechError(" + JSONObject.quote(msg) + ")")
            }

            override fun onResults(results: Bundle?) {
                val t = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                js("window.onSpeech && window.onSpeech(" + JSONObject.quote(t) + ", true)")
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val t = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: ""
                if (t.isNotEmpty()) {
                    js("window.onSpeech && window.onSpeech(" + JSONObject.quote(t) + ", false)")
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU")
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L)
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 3000L)
        r.startListening(intent)
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 1) {
            val ok = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            if (ok && pendingListen) {
                pendingListen = false
                startSpeech()
            } else {
                pendingListen = false
                js("window.onSpeechError && window.onSpeechError('Нужно разрешение на микрофон')")
            }
        }
    }

    inner class Bridge {
        @JavascriptInterface
        fun startListening() {
            runOnUiThread {
                tts?.stop()
                startSpeech()
            }
        }

        @JavascriptInterface
        fun stopListening() {
            runOnUiThread { recognizer?.stopListening() }
        }

        @JavascriptInterface
        fun cancelListening() {
            runOnUiThread { recognizer?.cancel() }
        }

        @JavascriptInterface
        fun speak(text: String) {
            runOnUiThread {
                if (ttsReady) {
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, "u")
                } else {
                    js("window.onTtsDone && window.onTtsDone()")
                }
            }
        }

        @JavascriptInterface
        fun httpGet(id: String, url: String) {
            thread {
                var ok = true
                var result: String
                try {
                    val c = URL(url).openConnection() as HttpURLConnection
                    c.connectTimeout = 15000
                    c.readTimeout = 15000
                    result = c.inputStream.bufferedReader().use { it.readText() }
                } catch (e: Exception) {
                    ok = false
                    result = e.toString()
                }
                js(
                    "window.onHttp(" + JSONObject.quote(id) + "," + ok + "," +
                        JSONObject.quote(result) + ")"
                )
            }
        }

        @JavascriptInterface
        fun httpReq(id: String, method: String, url: String, headers: String, body: String) {
            thread {
                var ok = true
                var result: String
                try {
                    val c = URL(url).openConnection() as HttpURLConnection
                    c.requestMethod = method
                    c.connectTimeout = 15000
                    c.readTimeout = 15000
                    val h = JSONObject(headers)
                    for (k in h.keys()) {
                        c.setRequestProperty(k, h.getString(k))
                    }
                    if (body.isNotEmpty()) {
                        c.doOutput = true
                        c.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
                    }
                    val code = c.responseCode
                    val stream = if (code in 200..299) c.inputStream else c.errorStream
                    val text = stream?.bufferedReader()?.use { it.readText() } ?: ""
                    result = JSONObject().put("status", code).put("body", text).toString()
                } catch (e: Exception) {
                    ok = false
                    result = e.toString()
                }
                js(
                    "window.onHttp(" + JSONObject.quote(id) + "," + ok + "," +
                        JSONObject.quote(result) + ")"
                )
            }
        }
        @JavascriptInterface
        @JavascriptInterface
        fun appVersion(): String {
            return packageManager.getPackageInfo(packageName, 0).longVersionCode.toString()
        }

        @JavascriptInterface
        fun checkUpdate(manual: Boolean) {
            thread {
                try {
                    val c = URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection() as HttpURLConnection
                    c.setRequestProperty("Accept", "application/vnd.github+json")
                    c.setRequestProperty("User-Agent", "DiabetDiary")
                    c.connectTimeout = 15000
                    c.readTimeout = 15000
                    val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
                    val tag = j.getString("tag_name")
                    val code = tag.substringAfterLast('-').toLongOrNull() ?: 0L
                    val assets = j.getJSONArray("assets")
                    var url = ""
                    for (i in 0 until assets.length()) {
                        val a = assets.getJSONObject(i)
                        if (a.getString("name").endsWith(".apk")) {
                            url = a.getString("browser_download_url")
                            break
                        }
                    }
                    val current = packageManager.getPackageInfo(packageName, 0).longVersionCode
                    if (code > current && url.isNotEmpty()) {
                        js("window.onUpdate && window.onUpdate(" + code + "," + JSONObject.quote(url) + ")")
                    } else if (manual) {
                        js("window.onUpdateMsg && window.onUpdateMsg('Установлена последняя версия')")
                    }
                } catch (e: Exception) {
                    if (manual) {
                        js("window.onUpdateMsg && window.onUpdateMsg(" + JSONObject.quote("Не удалось проверить: " + e) + ")")
                    }
                }
            }
        }

        @JavascriptInterface
        fun installUpdate(url: String) {
            runOnUiThread {
                if (!packageManager.canRequestPackageInstalls()) {
                    toast("Разреши установку из этого приложения, вернись и нажми «Обновить» ещё раз")
                    startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + packageName)))
                    return@runOnUiThread
                }
                java.io.File(getExternalFilesDir(null), "update.apk").delete()
                val dm = getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager
                val r = DownloadManager.Request(Uri.parse(url))
                r.setTitle("Дневник диабетика")
                r.setMimeType("application/vnd.android.package-archive")
                r.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                r.setDestinationInExternalFilesDir(this@MainActivity, null, "update.apk")
                downloadId = dm.enqueue(r)
                toast("Скачиваю обновление…")
            }
        }

        fun saveFile(name: String, content: String) {
            try {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, "text/csv")
                    put(MediaStore.Downloads.RELATIVE_PATH, "Download")
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: throw IllegalStateException("не удалось создать файл")
                contentResolver.openOutputStream(uri)!!.use {
                    it.write(("\uFEFF" + content).toByteArray(Charsets.UTF_8))
                }
                toast("Сохранено в папку Загрузки: $name")
            } catch (e: Exception) {
                toast("Ошибка сохранения: $e")
            }
        }
    }
}
