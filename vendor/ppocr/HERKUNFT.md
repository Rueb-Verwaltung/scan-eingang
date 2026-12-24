Texterkennung auf dem Gerät (C194)
- PP-OCRv6_det_small.onnx, PP-OCRv6_rec_small_latein.onnx: PaddleOCR, ONNX-Fassung von RapidOCR v3.10.0, Apache-2.0 (npm: @deepailab/ocr-detector, @deepailab/ocr-recognizer)
- Lesemodell geändert: letzte Schicht auf lateinische Zeichen gekürzt (schneller, kleiner), übrige Gewichte unverändert. zeichen.txt: die verbliebenen Zeichen
- ort.wasm.min.js, ort-wasm-simd-threaded.*: onnxruntime-web 1.31.1, MIT
Neue Fassung: Dateien tauschen und SPEICHER in lesen-werker.js hochzählen.
