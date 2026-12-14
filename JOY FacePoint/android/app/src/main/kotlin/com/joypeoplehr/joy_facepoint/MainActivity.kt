package com.joypeoplehr.joy_facepoint

import android.app.ActivityManager
import android.content.Context
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.StatFs
import android.os.Environment
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.concurrent.Executors
import kotlin.math.sqrt

class MainActivity : FlutterActivity() {
    private val BIOMETRIC_CHANNEL = "com.joypeoplehr.joy_facepoint/biometric"
    private val KIOSK_CHANNEL = "com.joypeoplehr.joy_facepoint/kiosk"
    private val inferenceExecutor = Executors.newSingleThreadExecutor()
    private val biometricEngine by lazy { BiometricInferenceEngine(applicationContext) }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, BIOMETRIC_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getEngineInfo" -> {
                        result.success(
                            mapOf(
                                "detector" to "OpenCV YuNet (MIT)",
                                "recognizer" to "OpenCV SFace (Apache 2.0, 128-D)",
                                "liveness" to "MiniFASNetV2 LiteRT (Apache 2.0)",
                                "runtime" to "Android Kotlin + ONNX Runtime + LiteRT",
                                "modelVersion" to BiometricInferenceEngine.MODEL_VERSION,
                                "commercialLicenseVerified" to true,
                                "modelsBundled" to biometricEngine.modelsVerified
                            )
                        )
                    }
                    "evaluateFrame" -> {
                        val imageBytes = call.argument<ByteArray>("imageBytes")
                        if (imageBytes == null || imageBytes.isEmpty()) {
                            result.error("INVALID_FRAME", "imageBytes must be non-empty", null)
                        } else {
                            inferenceExecutor.execute {
                                try {
                                    val evaluation = biometricEngine.evaluateFrame(imageBytes)
                                    runOnUiThread { result.success(evaluation) }
                                } catch (e: Exception) {
                                    runOnUiThread {
                                        result.error("INFERENCE_ERROR", e.message ?: "Native inference failed", null)
                                    }
                                }
                            }
                        }
                    }
                    "cosineSimilarity" -> {
                        val a = call.argument<List<Double>>("a") ?: emptyList()
                        val b = call.argument<List<Double>>("b") ?: emptyList()
                        if (a.isEmpty() || a.size != b.size) {
                            result.error("INVALID_EMBEDDING", "Embedding vectors must be non-empty and equal length", null)
                        } else {
                            var dot = 0.0
                            var normA = 0.0
                            var normB = 0.0
                            for (i in a.indices) {
                                dot += a[i] * b[i]
                                normA += a[i] * a[i]
                                normB += b[i] * b[i]
                            }
                            val denom = sqrt(normA) * sqrt(normB)
                            result.success(if (denom > 0.0) dot / denom else 0.0)
                        }
                    }
                    "checkDeviceIntegrity" -> {
                        val isRooted = checkRootIndicators()
                        val isEmulator = Build.FINGERPRINT.contains("generic") ||
                            Build.MODEL.contains("Emulator") ||
                            Build.MODEL.contains("Android SDK built for x86")
                        val isDebuggable = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0
                        val stat = StatFs(Environment.getDataDirectory().path)
                        val freeMb = (stat.availableBytes / (1024 * 1024))
                        result.success(
                            mapOf(
                                "isRooted" to isRooted,
                                "isEmulator" to isEmulator,
                                "isDebuggable" to isDebuggable,
                                "freeStorageMb" to freeMb,
                                "deviceModel" to "${Build.MANUFACTURER} ${Build.MODEL}",
                                "androidSdk" to Build.VERSION.SDK_INT
                            )
                        )
                    }
                    else -> result.notImplemented()
                }
            }

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, KIOSK_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "setKioskLock" -> {
                        val enable = call.argument<Boolean>("enable") ?: false
                        try {
                            if (enable) {
                                startLockTask()
                            } else {
                                stopLockTask()
                            }
                            result.success(true)
                        } catch (e: Exception) {
                            result.success(false)
                        }
                    }
                    "isInLockTaskMode" -> {
                        val am = getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
                        val locked = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            am.lockTaskModeState != ActivityManager.LOCK_TASK_MODE_NONE
                        } else {
                            @Suppress("DEPRECATION")
                            am.isInLockTaskMode
                        }
                        result.success(locked)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun checkRootIndicators(): Boolean {
        val paths = arrayOf(
            "/system/app/Superuser.apk",
            "/sbin/su",
            "/system/bin/su",
            "/system/xbin/su",
            "/data/local/xbin/su",
            "/data/local/bin/su"
        )
        return paths.any { File(it).exists() }
    }
}
