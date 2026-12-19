package com.joypeoplehr.joy_facepoint

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import androidx.exifinterface.media.ExifInterface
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
import kotlin.math.sqrt

class BiometricInferenceEngine(private val context: Context) {

    companion object {
        const val MODEL_VERSION = "yunet2023mar+sface2021dec-aligned+minifasnetv2"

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

        val face = detections.first()
        val livenessScore = runMiniFASNetLiveness(livenessInput(bitmap, face))
        val embedding = runSFaceEmbedding(alignFace(bitmap, face))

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

    /** Detection only, for the live preview: no liveness, no embedding. Boxes are 0..1 of the upright frame. */
    fun detectFaces(
        y: ByteArray, yRow: Int,
        u: ByteArray, v: ByteArray, uvRow: Int, uvPixel: Int,
        width: Int, height: Int, rotation: Int
    ): Map<String, Any> {
        ensureInitialized()
        val pixels = FrameConverter.toArgb(y, yRow, u, v, uvRow, uvPixel, width, height, rotation)
        val turned = rotation == 90 || rotation == 270
        val w = if (turned) height else width
        val h = if (turned) width else height
        val bitmap = Bitmap.createBitmap(pixels, w, h, Bitmap.Config.ARGB_8888)
        return mapOf(
            "width" to w,
            "height" to h,
            "brightness" to computeMeanLuma(bitmap),
            "faces" to runYuNetDetection(bitmap).map { face ->
                mapOf(
                    "box" to listOf(
                        (face.left / w).toDouble(), (face.top / h).toDouble(),
                        (face.right / w).toDouble(), (face.bottom / h).toDouble()
                    ),
                    "points" to face.landmarks.flatMap { listOf((it.x / w).toDouble(), (it.y / h).toDouble()) }
                )
            }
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

    private fun runYuNetDetection(bitmap: Bitmap): List<Box> {
        val env = ortEnv!!
        val session = yunetSession!!

        // The 2023mar graph is fixed at 1x3x640x640, BGR 0-255.
        val size = 640
        val box = FaceGeometry.letterbox(bitmap.width, bitmap.height, size)
        val canvasBitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val matrix = Matrix().apply {
            postScale(box.scale, box.scale)
            postTranslate(box.padX, box.padY)
        }
        Canvas(canvasBitmap).drawBitmap(bitmap, matrix, Paint(Paint.FILTER_BITMAP_FLAG))

        val tensor = OnnxTensor.createTensor(env, bgrPlanes(canvasBitmap), longArrayOf(1, 3, size.toLong(), size.toLong()))
        val found = mutableListOf<Box>()
        tensor.use { input ->
            session.run(mapOf(session.inputNames.first() to input)).use { res ->
                for (stride in intArrayOf(8, 16, 32)) {
                    val cls = headRows(res, "cls_$stride")
                    val obj = headRows(res, "obj_$stride")
                    val bbox = headRows(res, "bbox_$stride")
                    val kps = headRows(res, "kps_$stride")
                    val cols = size / stride
                    for (i in cls.indices) {
                        val score = sqrt(cls[i][0].coerceIn(0f, 1f) * obj[i][0].coerceIn(0f, 1f))
                        if (score < 0.65f) continue
                        val col = (i % cols).toFloat()
                        val row = (i / cols).toFloat()
                        val cx = (col + bbox[i][0]) * stride
                        val cy = (row + bbox[i][1]) * stride
                        val w = exp(bbox[i][2]) * stride
                        val h = exp(bbox[i][3]) * stride
                        val topLeft = box.toSource(Point(cx - w / 2f, cy - h / 2f))
                        val bottomRight = box.toSource(Point(cx + w / 2f, cy + h / 2f))
                        val landmarks = (0 until 5).map { n ->
                            box.toSource(Point((kps[i][2 * n] + col) * stride, (kps[i][2 * n + 1] + row) * stride))
                        }
                        found.add(Box(topLeft.x, topLeft.y, bottomRight.x, bottomRight.y, score, landmarks))
                    }
                }
            }
        }
        return FaceGeometry.nms(found, 0.3f)
    }

    @Suppress("UNCHECKED_CAST")
    private fun headRows(result: OrtSession.Result, name: String): Array<FloatArray> =
        (result.get(name).get().value as Array<Array<FloatArray>>)[0]

    /** NCHW BGR float planes, raw 0-255. */
    private fun bgrPlanes(bitmap: Bitmap): FloatBuffer {
        val n = bitmap.width * bitmap.height
        val pixels = IntArray(n)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        val buffer = FloatBuffer.allocate(3 * n)
        for (i in 0 until n) {
            val p = pixels[i]
            buffer.put(i, (p and 0xFF).toFloat())
            buffer.put(n + i, ((p shr 8) and 0xFF).toFloat())
            buffer.put(2 * n + i, ((p shr 16) and 0xFF).toFloat())
        }
        return buffer
    }

    private fun livenessInput(bitmap: Bitmap, face: Box): Bitmap {
        val c = FaceGeometry.livenessCrop(face, bitmap.width, bitmap.height)
        val left = c.left.toInt().coerceIn(0, bitmap.width - 1)
        val top = c.top.toInt().coerceIn(0, bitmap.height - 1)
        val w = (c.right - c.left).toInt().coerceIn(1, bitmap.width - left)
        val h = (c.bottom - c.top).toInt().coerceIn(1, bitmap.height - top)
        return Bitmap.createScaledBitmap(Bitmap.createBitmap(bitmap, left, top, w, h), 80, 80, true)
    }

    // Model card (litert-community/Silent-Face-Anti-Spoofing-LiteRT): "[1, 3, 80, 80] NCHW, BGR,
    // raw 0-255 values (not divided by 255)"; output "[1, 3] softmax", class 1 = live.
    private fun runMiniFASNetLiveness(face: Bitmap): Double {
        val interpreter = livenessInterpreter!!
        val input = ByteBuffer.allocateDirect(4 * 3 * 80 * 80).order(ByteOrder.nativeOrder())
        input.asFloatBuffer().put(bgrPlanes(face))
        val output = Array(1) { FloatArray(3) }
        interpreter.run(input, output)
        return output[0][1].toDouble().coerceIn(0.0, 1.0)
    }

    private fun alignFace(bitmap: Bitmap, face: Box): Bitmap {
        val matrix = Matrix().apply {
            setValues(FaceGeometry.similarityTransform(face.landmarks, FaceGeometry.SFACE_TEMPLATE))
        }
        val aligned = Bitmap.createBitmap(112, 112, Bitmap.Config.ARGB_8888)
        Canvas(aligned).drawBitmap(bitmap, matrix, Paint(Paint.FILTER_BITMAP_FLAG))
        return aligned
    }

    private fun runSFaceEmbedding(face: Bitmap): List<Double> {
        val env = ortEnv!!
        val session = sfaceSession!!

        // RGB 0-255 untouched: the graph itself subtracts 127.5 and scales by 1/128.
        val n = 112 * 112
        val pixels = IntArray(n)
        face.getPixels(pixels, 0, 112, 0, 0, 112, 112)
        val buffer = FloatBuffer.allocate(3 * n)
        for (i in 0 until n) {
            val p = pixels[i]
            buffer.put(i, ((p shr 16) and 0xFF).toFloat())
            buffer.put(n + i, ((p shr 8) and 0xFF).toFloat())
            buffer.put(2 * n + i, (p and 0xFF).toFloat())
        }

        val tensor = OnnxTensor.createTensor(env, buffer, longArrayOf(1, 3, 112, 112))
        return tensor.use { input ->
            session.run(mapOf(session.inputNames.first() to input)).use { res ->
                @Suppress("UNCHECKED_CAST")
                val raw = (res[0].value as Array<FloatArray>)[0]
                var normSq = 0.0
                for (v in raw) normSq += v * v
                val norm = sqrt(normSq).coerceAtLeast(1e-9)
                raw.map { it / norm }
            }
        }
    }
}
