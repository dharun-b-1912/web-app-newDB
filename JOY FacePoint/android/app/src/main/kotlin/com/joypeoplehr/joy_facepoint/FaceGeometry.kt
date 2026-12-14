package com.joypeoplehr.joy_facepoint

import kotlin.math.max
import kotlin.math.min

data class Point(val x: Float, val y: Float)

data class Box(
    val left: Float,
    val top: Float,
    val right: Float,
    val bottom: Float,
    val score: Float,
    val landmarks: List<Point> = emptyList(),
)

data class Letterbox(val scale: Float, val padX: Float, val padY: Float) {
    fun toSource(p: Point) = Point((p.x - padX) / scale, (p.y - padY) / scale)
}

/** Pure geometry, no Android imports, so it runs in JVM unit tests. */
object FaceGeometry {
    /** OpenCV FaceRecognizerSF 112x112 landmark template: eyes, nose, mouth corners (image left first). */
    val SFACE_TEMPLATE = listOf(
        Point(38.2946f, 51.6963f),
        Point(73.5318f, 51.5014f),
        Point(56.0252f, 71.7366f),
        Point(41.5493f, 92.3655f),
        Point(70.7299f, 92.2041f),
    )

    fun letterbox(w: Int, h: Int, size: Int = 640): Letterbox {
        val scale = min(size.toFloat() / w, size.toFloat() / h)
        return Letterbox(scale, (size - w * scale) / 2f, (size - h * scale) / 2f)
    }

    /** Least-squares rotation + uniform scale + shift (no reflection), as row-major 3x3. */
    fun similarityTransform(src: List<Point>, dst: List<Point>): FloatArray {
        val sx = src.map { it.x }.average().toFloat()
        val sy = src.map { it.y }.average().toFloat()
        val dx = dst.map { it.x }.average().toFloat()
        val dy = dst.map { it.y }.average().toFloat()
        var dot = 0f
        var cross = 0f
        var norm = 0f
        for (i in src.indices) {
            val x = src[i].x - sx
            val y = src[i].y - sy
            val u = dst[i].x - dx
            val v = dst[i].y - dy
            dot += x * u + y * v
            cross += x * v - y * u
            norm += x * x + y * y
        }
        val a = dot / norm
        val b = cross / norm
        return floatArrayOf(a, -b, dx - a * sx + b * sy, b, a, dy - b * sx - a * sy, 0f, 0f, 1f)
    }

    private fun iou(a: Box, b: Box): Float {
        val w = max(0f, min(a.right, b.right) - max(a.left, b.left))
        val h = max(0f, min(a.bottom, b.bottom) - max(a.top, b.top))
        val overlap = w * h
        val union = (a.right - a.left) * (a.bottom - a.top) + (b.right - b.left) * (b.bottom - b.top) - overlap
        return if (union > 0f) overlap / union else 0f
    }

    fun nms(boxes: List<Box>, threshold: Float): List<Box> {
        val kept = mutableListOf<Box>()
        for (box in boxes.sortedByDescending { it.score }) {
            if (kept.none { iou(it, box) > threshold }) kept.add(box)
        }
        return kept
    }

    /** Minivision CropImage: [scale]x the face box, shrunk to fit and shifted inside the image. */
    fun livenessCrop(face: Box, imageW: Int, imageH: Int, scale: Float = 2.7f): Box {
        val w = face.right - face.left
        val h = face.bottom - face.top
        val s = min(scale, min((imageW - 1) / w, (imageH - 1) / h))
        val cropW = w * s
        val cropH = h * s
        val left = ((face.left + face.right - cropW) / 2f).coerceIn(0f, max(0f, imageW - 1 - cropW))
        val top = ((face.top + face.bottom - cropH) / 2f).coerceIn(0f, max(0f, imageH - 1 - cropH))
        return Box(left, top, left + cropW, top + cropH, face.score)
    }
}
