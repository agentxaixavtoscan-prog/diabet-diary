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
import android.os.Handler
import android.os.Looper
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
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import kotlin.concurrent.thread

class MainActivity : Activity() {

    private lateinit var web: WebView
    private var recognizer: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private val voiceHandler = Handler(Looper.getMainLooper())
    private var utteranceSeq = 0L
    private var activeUtterance: String? = null
    private var speechDeadline: Runnable? = null
    private var ttsDeadline: Runnable? = null
    private var preferOfflineNext = false
    private var preferVoskNext = false
    private var selectedVoiceEngine = "auto"
    private val localVoice by lazy { OfflineVoice(this) }

    private fun cancelSpeech() {
        localVoice.cancel()
        speechDeadline?.let(voiceHandler::removeCallbacks)
        speechDeadline = null
        val old = recognizer
        recognizer = null
        runCatching { old?.cancel() }
        runCatching { old?.destroy() }
    }

    private fun finishUtterance(id: String?, failed: Boolean = false) {
        runOnUiThread {
            if (id == null || activeUtterance != id) return@runOnUiThread
            activeUtterance = null
            ttsDeadline?.let(voiceHandler::removeCallbacks)
            ttsDeadline = null
            if (failed) toast("Русская озвучка недоступна. Ответ остаётся на экране.")
            js("window.onTtsDone && window.onTtsDone()")
        }
    }

    private fun cancelUtterance() {
        activeUtterance = null
        ttsDeadline?.let(voiceHandler::removeCallbacks)
        ttsDeadline = null
        runCatching { tts?.stop() }
    }
    private var pendingListen = false
    private val downloads by lazy { getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager }
    private val updatePrefs by lazy { getSharedPreferences("updates", MODE_PRIVATE) }
    @Volatile private var foreground = false
    private val dlReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == DownloadManager.ACTION_DOWNLOAD_COMPLETE && foreground) finishDownload()
        }
    }
    private val repo = "agentxaixavtoscan-prog/diabet-diary"

    private var pageReady = false
    private var pendingCopy: String? = null
    private fun deliverCopy() {
        val json = pendingCopy ?: return
        if (!pageReady) return
        pendingCopy = null
        js("window.restoreDiary(" + JSONObject.quote(json) + ")")
    }

    private val diary by lazy { android.util.AtomicFile(java.io.File(filesDir, "diary.json")) }

    @Synchronized
    private fun readLocalDiary(): String =
        try { diary.openRead().bufferedReader(Charsets.UTF_8).use { it.readText() } }
        catch (e: java.io.FileNotFoundException) {
            if (diary.baseFile.exists()) throw e
            ""
        }

    @Synchronized
    private fun storeLocalDiary(json: String) {
        val out = diary.startWrite()
        try {
            out.write(json.toByteArray(Charsets.UTF_8))
            diary.finishWrite(out)
        } catch (e: Exception) {
            diary.failWrite(out)
            throw e
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (resultCode != RESULT_OK || requestCode !in 81..82) return
        val uri = data?.data ?: return
        thread {
            try {
                if (requestCode == 81) {
                    val snapshot = readLocalDiary()
                    require(snapshot.isNotBlank())
                    val copy = JSONObject().put("format", "diabet-diary").put("version", 1)
                        .put("data", JSONObject(snapshot))
                    requireNotNull(contentResolver.openOutputStream(uri, "wt")).bufferedWriter(Charsets.UTF_8).use {
                        it.write(copy.toString())
                    }
                    toast("Резервная копия сохранена")
                } else {
                    val json = requireNotNull(contentResolver.openInputStream(uri)).bufferedReader(Charsets.UTF_8).use { it.readText() }
                    runOnUiThread { pendingCopy = json; deliverCopy() }
                }
            } catch (e: Exception) { toast("Не удалось прочитать или записать файл копии") }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        web = WebView(this)
        setContentView(web)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String) { pageReady = true; deliverCopy() }
            override fun shouldOverrideUrlLoading(view: WebView, request: android.webkit.WebResourceRequest) = true
        }
        web.webChromeClient = WebChromeClient()
        web.addJavascriptInterface(Bridge(), "Android")

        tts = TextToSpeech(this) { status ->
            if (status == TextToSpeech.SUCCESS) {
                val languageResult = tts?.setLanguage(Locale.forLanguageTag("ru-RU")) ?: TextToSpeech.ERROR
                ttsReady = languageResult >= TextToSpeech.LANG_AVAILABLE
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {}
                    override fun onDone(utteranceId: String?) {
                        finishUtterance(utteranceId)
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        finishUtterance(utteranceId, true)
                    }

                    override fun onError(utteranceId: String?, errorCode: Int) {
                        finishUtterance(utteranceId, true)
                    }
                })
            }
        }

        val dlFilter = IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE)
        if (Build.VERSION.SDK_INT >= 33) {
            registerReceiver(dlReceiver, dlFilter, Context.RECEIVER_EXPORTED)
        } else {
            registerReceiver(dlReceiver, dlFilter)
        }

        web.loadUrl("file:///android_asset/index.html")
    }

    override fun onResume() {
        super.onResume()
        foreground = true
        finishDownload()
        js("window.onAlertStatusChanged && window.onAlertStatusChanged()")
    }

    override fun onPause() {
        foreground = false
        if (recognizer != null || localVoice.isActive()) {
            cancelSpeech()
            speechError("Голосовой ввод остановлен: дневник не на экране.")
        }
        super.onPause()
    }

    private fun updateMessage(message: String) {
        js("window.onUpdateMsg && window.onUpdateMsg(" + JSONObject.quote(message) + ")")
    }

    private fun finishDownload() {
        val id = updatePrefs.getLong("id", -1)
        if (id < 0) return
        try {
            val status = downloads.query(DownloadManager.Query().setFilterById(id)).use {
                if (it.moveToFirst()) it.getInt(it.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) else -1
            }
            if (status == DownloadManager.STATUS_FAILED || status == -1) {
                updatePrefs.edit().remove("id").apply()
                updateMessage("Загрузка не завершилась. Нажми «Обновить», чтобы повторить.")
                return
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) return
            val uri = downloads.getUriForDownloadedFile(id) ?: throw IllegalStateException()
            if (!packageManager.canRequestPackageInstalls()) {
                updateMessage("APK скачан. Разреши установку для дневника и вернись в приложение.")
                if (updatePrefs.getBoolean("asked", false)) return
                updatePrefs.edit().putBoolean("asked", true).apply()
                startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + packageName)))
                return
            }
            val install = Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            startActivity(install)
            updatePrefs.edit().remove("id").apply()
        } catch (e: Exception) {
            updatePrefs.edit().remove("id").apply()
            updateMessage("Не удалось открыть скачанный APK. Нажми «Обновить», чтобы повторить.")
        }
    }

    override fun onDestroy() {
        unregisterReceiver(dlReceiver)
        cancelSpeech()
        localVoice.close()
        cancelUtterance()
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
        if (!foreground) {
            speechError("Открой дневник и нажми микрофон ещё раз.")
            return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingListen = true
            requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1)
            return
        }
        val offlineAvailable = Build.VERSION.SDK_INT >= 31 &&
            runCatching { SpeechRecognizer.isOnDeviceRecognitionAvailable(this) }.getOrDefault(false)
        val standardAvailable = runCatching { SpeechRecognizer.isRecognitionAvailable(this) }.getOrDefault(false)
        if (selectedVoiceEngine == "vosk" || preferVoskNext || (!standardAvailable && !offlineAvailable)) {
            preferVoskNext = false
            startLocalSpeech()
            return
        }
        val offline = offlineAvailable && (preferOfflineNext || !standardAvailable)
        preferOfflineNext = false
        cancelSpeech()
        val r = try {
            if (offline && Build.VERSION.SDK_INT >= 31)
                SpeechRecognizer.createOnDeviceSpeechRecognizer(this)
            else SpeechRecognizer.createSpeechRecognizer(this)
        } catch (_: Exception) {
            startLocalSpeech()
            return
        }
        recognizer = r
        var heard = false
        fun current() = recognizer === r
        fun fail(error: Int) {
            if (!current()) return
            cancelSpeech()
            // Never re-submit captured words. A different engine is tried only on
            // the next explicit listening attempt, or automatically before speech.
            val canFallback = !offline && offlineAvailable && error in listOf(
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
                SpeechRecognizer.ERROR_SERVER, SpeechRecognizer.ERROR_SERVER_DISCONNECTED,
                SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE, SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED)
            if (canFallback && !heard) {
                preferOfflineNext = true
                startSpeech()
                return
            }
            if (canFallback) preferOfflineNext = true
            val serviceFailure = error in listOf(
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT,
                SpeechRecognizer.ERROR_SERVER, SpeechRecognizer.ERROR_SERVER_DISCONNECTED,
                SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE, SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED)
            if (serviceFailure && !canFallback) {
                if (!heard) { startLocalSpeech(); return }
                preferVoskNext = true
            }
            val msg = when (error) {
                SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                    "Не расслышал. Нажми микрофон ещё раз."
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                    if (canFallback) "Нет связи. Повтори команду: попробую локальное распознавание."
                    else "Нет сети для распознавания речи."
                SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE, SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED ->
                    "Русское распознавание недоступно. Проверь загрузку русского языка в настройках голосового ввода Android."
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Нет доступа к микрофону."
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Микрофон занят. Нажми ещё раз."
                else -> "Ошибка распознавания ($error). Повтори команду."
            }
            speechError(msg)
        }
        r.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                if (!current()) return
                speechDeadline?.let(voiceHandler::removeCallbacks)
                speechDeadline = Runnable {
                    if (current()) {
                        cancelSpeech()
                        speechError("Не получен итог распознавания. Повтори команду.")
                    }
                }.also { voiceHandler.postDelayed(it, 60000L) }
                js("window.onSpeechState && window.onSpeechState('listening')")
            }
            override fun onBeginningOfSpeech() { if (current()) heard = true }
            override fun onRmsChanged(rmsdB: Float) {}
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEndOfSpeech() {
                if (!current()) return
                js("window.onSpeechState && window.onSpeechState('processing')")
                speechDeadline?.let(voiceHandler::removeCallbacks)
                speechDeadline = Runnable {
                    if (current()) {
                        cancelSpeech()
                        speechError("Распознавание не вернуло текст. Повтори команду.")
                    }
                }.also { voiceHandler.postDelayed(it, 12000L) }
            }
            override fun onError(error: Int) { fail(error) }
            override fun onResults(results: Bundle?) {
                if (!current()) return
                val choices = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.map(String::trim)?.filter(String::isNotBlank)?.distinct()?.take(5).orEmpty()
                cancelSpeech()
                deliverVoiceResult(choices)
            }
            override fun onPartialResults(partialResults: Bundle?) {
                if (!current()) return
                val t = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
                if (t.isNotBlank()) {
                    heard = true
                    js("window.onSpeech && window.onSpeech(" + JSONObject.quote(t) + ", false)")
                }
            }
            override fun onEvent(eventType: Int, params: Bundle?) {}
        })
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ru-RU")
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
        if (offline) intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
        if (Build.VERSION.SDK_INT >= 33) {
            // Only generic vocabulary; never diary contents, patient details or values.
            intent.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, arrayListOf(
                "приём пищи", "граммов", "углеводы", "инсулин", "подколола", "подколол",
                "единицы", "сахар", "ночь", "полтора", "запиши", "покажи историю",
                "гречка", "овсянка", "картофельное пюре"))
        }
        speechDeadline = Runnable {
            if (current()) {
                cancelSpeech()
                startLocalSpeech()
            }
        }.also { voiceHandler.postDelayed(it, 8000L) }
        try { r.startListening(intent) }
        catch (_: Exception) {
            cancelSpeech()
            startLocalSpeech()
        }
    }

    private fun startLocalSpeech() {
        cancelSpeech()
        if (!foreground) return
        localVoice.start(object : OfflineVoice.Listener {
            override fun status(state: String) {
                js("window.onSpeechState && window.onSpeechState(" + JSONObject.quote(state) + ")")
            }
            override fun partial(text: String) {
                js("window.onSpeech && window.onSpeech(" + JSONObject.quote(text) + ", false)")
            }
            override fun result(choices: List<String>) { deliverVoiceResult(choices) }
            override fun error(message: String) { speechError(message) }
        })
    }

    private fun deliverVoiceResult(choices: List<String>) {
        val t = choices.firstOrNull().orEmpty()
        if (t.isBlank()) { speechError("Не расслышал. Нажми микрофон ещё раз."); return }
        js("window.onSpeech && window.onSpeech(" + JSONObject.quote(t) + ", true, " + JSONArray(choices).toString() + ")")
    }

    private fun speechError(message: String) {
        js("window.onSpeechError && window.onSpeechError(" + JSONObject.quote(message) + ")")
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 26) js("window.onAlertStatusChanged && window.onAlertStatusChanged()")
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
        fun readDiary(): String? = try { readLocalDiary() }
            catch (e: Exception) { toast("Не удалось прочитать дневник"); null }

        @JavascriptInterface
        fun writeDiary(json: String): Boolean = try {
            storeLocalDiary(json)
            try { TailReminders.reconcile(this@MainActivity, json) }
            catch (_: Exception) { toast("Дневник сохранён, но напоминания не обновились") }
            true
        } catch (_: Exception) { false }

        @JavascriptInterface
        fun tailReminderStatus(): String = TailReminders.status(this@MainActivity)

        @JavascriptInterface
        fun glucoseAlertsStatus(): String = GlucoseAlerts.status(this@MainActivity)

        @JavascriptInterface
        fun configureGlucoseAlerts(json: String): String {
            val obj = if (json.length <= 12_000) runCatching { JSONObject(json) }.getOrNull() else null
            if (obj == null || (!foreground && obj.optBoolean("enabled"))) {
                return JSONObject().put("state", "invalid").toString()
            }
            return GlucoseAlerts.configure(this@MainActivity, json)
        }

        @JavascriptInterface
        fun openAlertSetting(kind: String) {
            runOnUiThread {
                if (!foreground) return@runOnUiThread
                TailReminders.channel(this@MainActivity)
                val pkg = Uri.parse("package:" + packageName)
                val intent = when (kind) {
                    "notification" -> {
                        if (Build.VERSION.SDK_INT >= 33 &&
                            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED &&
                            !getPreferences(MODE_PRIVATE).getBoolean("asked_notifications", false)) {
                            getPreferences(MODE_PRIVATE).edit().putBoolean("asked_notifications", true).apply()
                            requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 26)
                            return@runOnUiThread
                        }
                        Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                    }
                    "exact" -> {
                        if (Build.VERSION.SDK_INT < 31) {
                            toast("Точные напоминания доступны")
                            return@runOnUiThread
                        }
                        Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, pkg)
                    }
                    "channel", "tailChannel" -> Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, packageName)
                        .putExtra(Settings.EXTRA_CHANNEL_ID, if (kind == "tailChannel") TailReminders.CHANNEL else "glucose_alerts")
                    else -> return@runOnUiThread
                }
                try { startActivity(intent) }
                catch (_: Exception) { toast("Эта настройка недоступна на телефоне") }
            }
        }

        @JavascriptInterface
        fun chooseBackupFile(export: Boolean) {
            runOnUiThread {
                val intent = Intent(if (export) Intent.ACTION_CREATE_DOCUMENT else Intent.ACTION_OPEN_DOCUMENT)
                intent.addCategory(Intent.CATEGORY_OPENABLE)
                intent.type = if (export) "application/json" else "*/*"
                if (export) intent.putExtra(Intent.EXTRA_TITLE, "diary-" + System.currentTimeMillis() + ".json")
                try { startActivityForResult(intent, if (export) 81 else 82) }
                catch (e: Exception) { toast("Не удалось открыть выбор файла") }
            }
        }

        @JavascriptInterface
        fun startListening(engine: String) {
            runOnUiThread {
                selectedVoiceEngine = if (engine == "vosk") "vosk" else "auto"
                cancelUtterance()
                startSpeech()
            }
        }

        @JavascriptInterface
        fun stopListening() {
            runOnUiThread {
                if (localVoice.isActive()) localVoice.stop() else recognizer?.stopListening()
            }
        }

        @JavascriptInterface
        fun cancelListening() {
            runOnUiThread { pendingListen = false; cancelSpeech() }
        }

        @JavascriptInterface
        fun speak(text: String) {
            runOnUiThread {
                cancelUtterance()
                val id = "u" + (++utteranceSeq)
                activeUtterance = id
                val result = if (ttsReady) runCatching {
                    tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, id) ?: TextToSpeech.ERROR
                }.getOrDefault(TextToSpeech.ERROR) else TextToSpeech.ERROR
                if (result == TextToSpeech.ERROR) finishUtterance(id, true)
                else ttsDeadline = Runnable {
                    if (activeUtterance == id) {
                        runCatching { tts?.stop() }
                        finishUtterance(id, true)
                    }
                }.also { voiceHandler.postDelayed(it, 45000L) }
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
                    c.instanceFollowRedirects = false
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
        fun appVersion(): String {
            return packageManager.getPackageInfo(packageName, 0).longVersionCode.toString()
        }

        @JavascriptInterface
        fun checkUpdate(manual: Boolean, install: Boolean) {
            thread {
                try {
                    val c = URL("https://api.github.com/repos/" + repo + "/releases/latest").openConnection() as HttpURLConnection
                    c.setRequestProperty("Accept", "application/vnd.github+json")
                    c.setRequestProperty("User-Agent", "DiabetDiary")
                    c.connectTimeout = 15000
                    c.readTimeout = 15000
                    val j = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
                    val tag = j.getString("tag_name")
                    val code = Regex("build-([0-9]+)").matchEntire(tag)?.groupValues?.get(1)?.toLongOrNull()
                        ?: throw IllegalStateException("Неизвестный номер сборки")
                    val assets = j.getJSONArray("assets")
                    var url = ""
                    for (i in 0 until assets.length()) {
                        val a = assets.getJSONObject(i)
                        if (a.getString("name") == "app-debug.apk") {
                            url = a.getString("browser_download_url")
                            break
                        }
                    }
                    val current = packageManager.getPackageInfo(packageName, 0).longVersionCode
                    if (code > current && !url.startsWith("https://github.com/$repo/releases/download/$tag/")) throw IllegalStateException("APK отсутствует в релизе")
                    if (code > current) {
                        if (install) {
                            js("window.onUpdateMsg && window.onUpdateMsg('Скачиваю версию " + code + "…')")
                            installUpdate(url)
                        } else {
                            js("window.onUpdate && window.onUpdate(" + code + "," + JSONObject.quote(url) + ")")
                        }
                    } else if (manual) {
                        js("window.onUpdateMsg && window.onUpdateMsg('Установлена последняя версия (" + current + ")')")
                    }
                } catch (e: java.io.FileNotFoundException) {
                    if (manual) {
                        js("window.onUpdateMsg && window.onUpdateMsg('Релизов нет или репозиторий приватный')")
                    }
                } catch (e: Exception) {
                    if (manual) {
                        js("window.onUpdateMsg && window.onUpdateMsg(" + JSONObject.quote("Не удалось проверить: " + e) + ")")
                    }
                }
            }
        }

        private fun installUpdate(url: String) {
            runOnUiThread {
                try {
                    if (updatePrefs.getLong("id", -1) >= 0) {
                        updatePrefs.edit().remove("asked").apply()
                        updateMessage("Проверяю загруженное обновление…")
                        finishDownload()
                        return@runOnUiThread
                    }
                    val request = DownloadManager.Request(Uri.parse(url))
                    request.setTitle("Дневник диабетика")
                    request.setMimeType("application/vnd.android.package-archive")
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                    val name = "update-" + System.currentTimeMillis() + ".apk"
                    request.setDestinationInExternalFilesDir(this@MainActivity, null, name)
                    updatePrefs.edit().putLong("id", downloads.enqueue(request)).remove("asked").apply()
                    updateMessage("Скачиваю APK с GitHub…")
                } catch (e: Exception) {
                    updateMessage("Не удалось начать загрузку APK.")
                }
            }
        }

        @JavascriptInterface
        fun saveExcel(name: String, content: String): String {
            // Keep this allowlist synchronized with the four JS export kinds.
            if (!name.matches(Regex("""diabet_(meals|days|foods|history)_\d{4}-\d{2}-\d{2}\.xlsx"""))) return "invalid_name"
            val bytes = try {
                android.util.Base64.decode(content, android.util.Base64.DEFAULT)
            } catch (_: IllegalArgumentException) { return "invalid_file" }
            if (bytes.size < 22 || bytes[0] != 0x50.toByte() || bytes[1] != 0x4b.toByte() ||
                bytes[2] != 0x03.toByte() || bytes[3] != 0x04.toByte()) return "invalid_file"
            var pending: Uri? = null
            return try {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, name)
                    put(MediaStore.Downloads.MIME_TYPE, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
                    put(MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: return "storage_error"
                pending = uri
                checkNotNull(contentResolver.openOutputStream(uri, "w")).use { it.write(bytes) }
                val published = ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }
                check(contentResolver.update(uri, published, null, null) == 1)
                "ok"
            } catch (e: Exception) {
                pending?.let { uri -> runCatching { contentResolver.delete(uri, null, null) } }
                when {
                    generateSequence<Throwable>(e) { it.cause }.take(8).any {
                        it is android.system.ErrnoException && it.errno == android.system.OsConstants.ENOSPC
                    } -> "no_space"
                    e is SecurityException -> "storage_denied"
                    else -> "storage_error"
                }
            }
        }
    }
}
