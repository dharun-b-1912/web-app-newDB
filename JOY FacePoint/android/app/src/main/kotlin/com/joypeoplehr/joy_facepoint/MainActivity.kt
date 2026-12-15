package com.joypeoplehr.joy_facepoint

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.content.pm.ApplicationInfo
import android.os.Build
import android.os.StatFs
import android.os.Environment
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.File
import java.util.concurrent.Executors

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
                    "detectFaces" -> {
                        val planes = call.argument<List<Map<String, Any>>>("planes")
                        val width = call.argument<Int>("width")
                        val height = call.argument<Int>("height")
                        val rotation = call.argument<Int>("rotation")
                        if (planes == null || planes.size < 3 || width == null || height == null || rotation == null) {
                            result.error("INVALID_FRAME", "three YUV planes and their size are required", null)
                        } else {
                            inferenceExecutor.execute {
                                try {
                                    val found = biometricEngine.detectFaces(
                                        planes[0]["bytes"] as ByteArray, planes[0]["rowStride"] as Int,
                                        planes[1]["bytes"] as ByteArray, planes[2]["bytes"] as ByteArray,
                                        planes[1]["rowStride"] as Int, planes[1]["pixelStride"] as Int,
                                        width, height, rotation
                                    )
                                    runOnUiThread { result.success(found) }
                                } catch (e: Exception) {
                                    runOnUiThread {
                                        result.error("DETECTION_ERROR", e.message ?: "Face detection failed", null)
                                    }
                                }
                            }
                        }
                    }
                    "seal", "open" -> {
                        val bytes = call.argument<ByteArray>("bytes")
                        if (bytes == null) {
                            result.error("INVALID_BYTES", "bytes required", null)
                        } else {
                            inferenceExecutor.execute {
                                try {
                                    val out = if (call.method == "seal") TemplateVault.seal(bytes) else TemplateVault.open(bytes)
                                    runOnUiThread { result.success(out) }
                                } catch (e: Exception) {
                                    runOnUiThread { result.error("VAULT_ERROR", e.message, null) }
                                }
                            }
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
                    "openAppSettings" -> {
                        try {
                            startActivity(
                                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", packageName, null))
                            )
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
