package com.joypeoplehr.joy_facepoint

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.graphics.RectF
import androidx.exifinterface.media.ExifInterface
import org.tensorflow.lite.DataType
import org.tensorflow.lite.Interpreter
import java.io.ByteArrayInputStream
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import java.nio.MappedByteBuffer
import java.nio.channels.FileChannel
import java.security.MessageDigest
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

class BiometricInferenceEngine(private val context: Context) {

    companion object {
        const val MODEL_VERSION = "yunet2023mar+sface2021dec+minifasnetv2"

        private val EXPECTED_SHA256 = mapOf(
            "models/face_detection_yunet_2023mar.onnx" to "8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4",
            "models/face_recognition_sface_2021dec.onnx" to "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79",
            "models/silentface.tflite" to "4ff758f470b757d9005b418c9978693f09b8f2a5e7b7ee848c160db21208e1b2"
        )
    }

    private var ortEnv: OrtEnvironment? = null
    private var yunetSession: OrtSession? = null
    private var sfaceSession: OrtSession? = null
    private var livenessInterpreter: Interpreter? = null

    val modelsVerified: Boolean by lazy { verifyAllModelHashes() }

    private fun verifyAllModelHashes(): Boolean {
        return try {
            EXPECTED_SHA256.all { (assetPath, expectedHash) ->
                val digest = MessageDigest.getInstance("SHA-256")
                context.assets.open(assetPath).use { input ->
                    val buffer = ByteArray(8192)
                    var read: Int
                    while (input.read(buffer).also { read = it } != -1) {
                        digest.update(buffer, 0, read)
                    }
                }
                val actual = digest.digest().joinToString("") { "%02x".format(it) }
                actual.equals(expectedHash, ignoreCase = true)
            }
        } catch (_: Exception) {
            false
        }
    }

    @Synchronized
    private fun ensureInitialized() {
        if (!modelsVerified) {
            throw IllegalStateException("Bundled biometric models failed SHA-256 integrity verification")
        }
        if (ortEnv == null) {
            ortEnv = OrtEnvironment.getEnvironment()
        }
        val env = ortEnv!!
        if (yunetSession == null) {
            val bytes = context.assets.open("models/face_detection_yunet_2023mar.onnx").use { it.readBytes() }
            yunetSession = env.createSession(bytes, OrtSession.SessionOptions())
        }
        if (sfaceSession == null) {
            val bytes = context.assets.open("models/face_recognition_sface_2021dec.onnx").use { it.readBytes() }
            sfaceSession = env.createSession(bytes, OrtSession.SessionOptions())
        }
        if (livenessInterpreter == null) {
            val mapped = loadMappedAsset("models/silentface.tflite")
            livenessInterpreter = Interpreter(mapped, Interpreter.Options().apply { setNumThreads(2) })
        }
    }

    private fun loadMappedAsset(assetPath: String): MappedByteBuffer {
        val afd = context.assets.openFd(assetPath)
        FileInputStream(afd.fileDescriptor).use { fis ->
            val channel = fis.channel
            return channel.map(FileChannel.MapMode.READ_ONLY, afd.startOffset, afd.declaredLength)
        }
    }

    fun evaluateFrame(imageBytes: ByteArray): Map<String, Any> {
        val startMs = System.currentTimeMillis()
        ensureInitialized()

        val rawBitmap = BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.size)
            ?: return mapOf(
                "faceCount" to 0,
                "qualityOk" to false,
                "brightness" to 0.0,
                "livenessScore" to 0.0,
                "embedding" to emptyList<Double>(),
                "inferenceMs" to (System.currentTimeMillis() - startMs),
                "modelVersion" to MODEL_VERSION,
                "modelsVerified" to modelsVerified,
                "error" to "Invalid camera image bytes"
            )

        val bitmap = applyExifOrientation(rawBitmap, imageBytes)
        val brightness = computeMeanLuma(bitmap)
        val qualityOk = brightness in 35.0..235.0 && bitmap.width >= 160 && bitmap.height >= 160
        if (!qualityOk) {
            return mapOf(
                "faceCount" to 0,
                "qualityOk" to false,
                "brightness" to brightness,
                "livenessScore" to 0.0,
                "embedding" to emptyList<Double>(),
                "inferenceMs" to (System.currentTimeMillis() - startMs),
                "modelVersion" to MODEL_VERSION,
                "modelsVerified" to modelsVerified,
                "error" to "Image lighting/resolution out of range (brightness=${"%.1f".format(brightness)})"
            )
        }

        val detections = runYuNetDetection(bitmap)
        if (detections.isEmpty()) {
            return mapOf(
                "faceCount" to 0,
                "qualityOk" to true,
                "brightness" to brightness,
                "livenessScore" to 0.0,
                "embedding" to emptyList<Double>(),
                "inferenceMs" to (System.currentTimeMillis() - startMs),
                "modelVersion" to MODEL_VERSION,
                "modelsVerified" to modelsVerified,
                "error" to "No face detected in frame"
            )
        }
        if (detections.size > 1) {
            return mapOf(
                "faceCount" to detections.size,
                "qualityOk" to true,
                "brightness" to brightness,
                "livenessScore" to 0.0,
                "embedding" to emptyList<Double>(),
                "inferenceMs" to (System.currentTimeMillis() - startMs),
                "modelVersion" to MODEL_VERSION,
                "modelsVerified" to modelsVerified,
                "error" to "Multiple faces detected (${detections.size}); require exactly 1 face"
            )
        }

        val faceRect = detections.first()
        val faceCrop = cropWithMargin(bitmap, faceRect, 0.25f)
        val livenessScore = runMiniFASNetLiveness(faceCrop)
        val embedding = runSFaceEmbedding(cropWithMargin(bitmap, faceRect, 0.05f))

        return mapOf(
            "faceCount" to 1,
            "qualityOk" to true,
            "brightness" to brightness,
            "livenessScore" to livenessScore,
            "embedding" to embedding,
            "inferenceMs" to (System.currentTimeMillis() - startMs),
            "modelVersion" to MODEL_VERSION,
            "modelsVerified" to modelsVerified
        )
    }

    private fun applyExifOrientation(bitmap: Bitmap, imageBytes: ByteArray): Bitmap {
        return try {
            val exif = ExifInterface(ByteArrayInputStream(imageBytes))
            val orientation = exif.getAttributeInt(
                ExifInterface.TAG_ORIENTATION,
                ExifInterface.ORIENTATION_NORMAL
            )
            val matrix = Matrix()
            when (orientation) {
                ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
                ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
                ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
                else -> return bitmap
            }
            Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        } catch (_: Exception) {
            bitmap
        }
    }

    private fun computeMeanLuma(bitmap: Bitmap): Double {
        val scaled = Bitmap.createScaledBitmap(bitmap, 64, 64, true)
        val pixels = IntArray(64 * 64)
        scaled.getPixels(pixels, 0, 64, 0, 0, 64, 64)
        var sum = 0.0
        for (p in pixels) {
            val r = (p shr 16) and 0xFF
            val g = (p shr 8) and 0xFF
            val b = p and 0xFF
            sum += 0.299 * r + 0.587 * g + 0.114 * b
        }
        return sum / pixels.size
    }

    private fun runYuNetDetection(bitmap: Bitmap): List<RectF> {
        val env = ortEnv ?: return emptyList()
        val session = yunetSession ?: return emptyList()

        // YuNet 2023mar expects NCHW float32 BGR input (e.g. 1x3x640x640 or 1x3x320x320)
        val inputW = 320
        val inputH = 320
        val resized = Bitmap.createScaledBitmap(bitmap, inputW, inputH, true)
        val pixels = IntArray(inputW * inputH)
        resized.getPixels(pixels, 0, inputW, 0, 0, inputW, inputH)

        val floatBuffer = FloatBuffer.allocate(3 * inputH * inputW)
        val channelSize = inputH * inputW
        for (i in 0 until channelSize) {
            val p = pixels[i]
            val r = ((p shr 16) and 0xFF).toFloat()
            val g = ((p shr 8) and 0xFF).toFloat()
            val b = (p and 0xFF).toFloat()
            floatBuffer.put(i, b)
            floatBuffer.put(channelSize + i, g)
            floatBuffer.put(2 * channelSize + i, r)
        }
        floatBuffer.rewind()

        val inputName = session.inputNames.first()
        val tensor = OnnxTensor.createTensor(env, floatBuffer, longArrayOf(1, 3, inputH.toLong(), inputW.toLong()))
        val results = tensor.use { t ->
            session.run(mapOf(inputName to t))
        }

        // Parse YuNet multi-scale or decoded output safely:
        // If decoded [N, 15] -> [x, y, w, h, ..., score]
        // If multi-scale cls/obj/bbox heads -> find highest-scoring anchor across strides 8, 16, 32
        val boxes = mutableListOf<RectF>()
        results.use { res ->
            if (res.size() == 1) {
                val out = res[0].value
                if (out is Array<*>) {
                    @Suppress("UNCHECKED_CAST")
                    val rows = out as? Array<FloatArray>
                    if (rows != null) {
                        for (row in rows) {
                            if (row.size >= 15 && row[14] >= 0.65f) {
                                val x = (row[0] / inputW) * bitmap.width
                                val y = (row[1] / inputH) * bitmap.height
                                val w = (row[2] / inputW) * bitmap.width
                                val h = (row[3] / inputH) * bitmap.height
                                boxes.add(RectF(x, y, x + w, y + h))
                            }
                        }
                    }
                }
            } else {
                // Multi-head YuNet 2023mar: cls_8, cls_16, cls_32, obj_8, obj_16, obj_32, bbox_8, bbox_16, bbox_32
                val strides = intArrayOf(8, 16, 32)
                var bestScore = 0.65f
                var bestRect: RectF? = null
                for (sIdx in strides.indices) {
                    val stride = strides[sIdx]
                    val clsName = "cls_$stride"
                    val objName = "obj_$stride"
                    val bboxName = "bbox_$stride"
                    val clsVal = res.get(clsName).orElse(null)?.value as? Array<*> ?: continue
                    val objVal = res.get(objName).orElse(null)?.value as? Array<*> ?: continue
                    val bboxVal = res.get(bboxName).orElse(null)?.value as? Array<*> ?: continue

                    @Suppress("UNCHECKED_CAST")
                    val clsArr = (clsVal[0] as? Array<FloatArray>) ?: continue
                    @Suppress("UNCHECKED_CAST")
                    val objArr = (objVal[0] as? Array<FloatArray>) ?: continue
                    @Suppress("UNCHECKED_CAST")
                    val bboxArr = (bboxVal[0] as? Array<FloatArray>) ?: continue

                    val cols = inputW / stride
                    for (idx in clsArr.indices) {
                        val score = sqrt((clsArr[idx][0].coerceIn(0f, 1f) * objArr[idx][0].coerceIn(0f, 1f)).toDouble()).toFloat()
                        if (score > bestScore) {
                            bestScore = score
                            val r = idx / cols
                            val c = idx % cols
                            val cx = (c + bboxArr[idx][0]) * stride
                            val cy = (r + bboxArr[idx][1]) * stride
                            val w = exp(bboxArr[idx][2].toDouble()).toFloat() * stride
                            val h = exp(bboxArr[idx][3].toDouble()).toFloat() * stride
                            val x1 = ((cx - w / 2f) / inputW) * bitmap.width
                            val y1 = ((cy - h / 2f) / inputH) * bitmap.height
                            val x2 = ((cx + w / 2f) / inputW) * bitmap.width
                            val y2 = ((cy + h / 2f) / inputH) * bitmap.height
                            bestRect = RectF(x1, y1, x2, y2)
                        }
                    }
                }
                if (bestRect != null) {
                    boxes.add(bestRect)
                }
            }
        }
        return boxes
    }

    private fun runMiniFASNetLiveness(faceBitmap: Bitmap): Double {
        val interpreter = livenessInterpreter ?: return 0.0
        val inputTensor = interpreter.getInputTensor(0)
        val shape = inputTensor.shape() // typically [1, 80, 80, 3] or [1, 3, 80, 80]
        val isNhwc = shape.size == 4 && shape[3] == 3
        val h = if (isNhwc) shape[1] else shape[2]
        val w = if (isNhwc) shape[2] else shape[3]

        val resized = Bitmap.createScaledBitmap(faceBitmap, w, h, true)
        val pixels = IntArray(w * h)
        resized.getPixels(pixels, 0, w, 0, 0, w, h)

        val inputBuffer: ByteBuffer
        if (inputTensor.dataType() == DataType.UINT8) {
            inputBuffer = ByteBuffer.allocateDirect(w * h * 3).order(ByteOrder.nativeOrder())
            for (p in pixels) {
                inputBuffer.put(((p shr 16) and 0xFF).toByte())
                inputBuffer.put(((p shr 8) and 0xFF).toByte())
                inputBuffer.put((p and 0xFF).toByte())
            }
        } else {
            inputBuffer = ByteBuffer.allocateDirect(4 * w * h * 3).order(ByteOrder.nativeOrder())
            if (isNhwc) {
                for (p in pixels) {
                    inputBuffer.putFloat(((p shr 16) and 0xFF) / 255.0f)
                    inputBuffer.putFloat(((p shr 8) and 0xFF) / 255.0f)
                    inputBuffer.putFloat((p and 0xFF) / 255.0f)
                }
            } else {
                val cSize = w * h
                val arr = FloatArray(3 * cSize)
                for (i in 0 until cSize) {
                    val p = pixels[i]
                    arr[i] = ((p shr 16) and 0xFF) / 255.0f
                    arr[cSize + i] = ((p shr 8) and 0xFF) / 255.0f
                    arr[2 * cSize + i] = (p and 0xFF) / 255.0f
                }
                for (v in arr) inputBuffer.putFloat(v)
            }
        }
        inputBuffer.rewind()

        val outTensor = interpreter.getOutputTensor(0)
        val outClasses = outTensor.shape().last()
        val output = Array(1) { FloatArray(outClasses) }
        interpreter.run(inputBuffer, output)

        val logits = output[0]
        // Softmax over classes; index 1 is "real" in Silent-Face-Anti-Spoofing (0=spoof, 1=real, 2=other)
        val maxLogit = logits.maxOrNull() ?: 0f
        val exps = logits.map { exp((it - maxLogit).toDouble()) }
        val sumExps = exps.sum().coerceAtLeast(1e-9)
        return if (outClasses >= 2) (exps[1] / sumExps).coerceIn(0.0, 1.0) else 0.0
    }

    private fun runSFaceEmbedding(faceBitmap: Bitmap): List<Double> {
        val env = ortEnv ?: return emptyList()
        val session = sfaceSession ?: return emptyList()

        val w = 112
        val h = 112
        val resized = Bitmap.createScaledBitmap(faceBitmap, w, h, true)
        val pixels = IntArray(w * h)
        resized.getPixels(pixels, 0, w, 0, 0, w, h)

        val floatBuffer = FloatBuffer.allocate(3 * h * w)
        val cSize = w * h
        for (i in 0 until cSize) {
            val p = pixels[i]
            val r = (((p shr 16) and 0xFF) - 127.5f) / 128.0f
            val g = (((p shr 8) and 0xFF) - 127.5f) / 128.0f
            val b = ((p and 0xFF) - 127.5f) / 128.0f
            floatBuffer.put(i, b)
            floatBuffer.put(cSize + i, g)
            floatBuffer.put(2 * cSize + i, r)
        }
        floatBuffer.rewind()

        val inputName = session.inputNames.first()
        val tensor = OnnxTensor.createTensor(env, floatBuffer, longArrayOf(1, 3, h.toLong(), w.toLong()))
        val results = tensor.use { t ->
            session.run(mapOf(inputName to t))
        }

        return results.use { res ->
            @Suppress("UNCHECKED_CAST")
            val raw = (res[0].value as Array<FloatArray>)[0]
            var normSq = 0.0
            for (v in raw) normSq += v * v
            val norm = sqrt(normSq).coerceAtLeast(1e-9)
            raw.map { (it / norm) }
        }
    }

    private fun cropWithMargin(bitmap: Bitmap, rect: RectF, marginRatio: Float): Bitmap {
        val w = rect.width()
        val h = rect.height()
        val left = max(0, (rect.left - w * marginRatio).toInt())
        val top = max(0, (rect.top - h * marginRatio).toInt())
        val right = min(bitmap.width, (rect.right + w * marginRatio).toInt())
        val bottom = min(bitmap.height, (rect.bottom + h * marginRatio).toInt())
        val cropW = max(16, right - left)
        val cropH = max(16, bottom - top)
        return Bitmap.createBitmap(bitmap, left, top, cropW, cropH)
    }
}
