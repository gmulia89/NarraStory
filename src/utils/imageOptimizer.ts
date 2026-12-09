export interface ImageOptimizationResult {
  blob: Blob;
  fileName: string;
  originalBytes: number;
  optimizedBytes: number;
  wasOptimized: boolean;
  wasResized: boolean;
  hasTransparency: boolean;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatOptimizationNotice(stats?: {
  originalBytes: number;
  optimizedBytes: number;
  wasOptimized: boolean;
}): string {
  if (!stats || !stats.wasOptimized || stats.originalBytes <= 0) return '';
  const savedPct = Math.round(
    ((stats.originalBytes - stats.optimizedBytes) / stats.originalBytes) * 100,
  );
  if (savedPct > 0) {
    return `${formatBytesCompact(stats.optimizedBytes)}, hemat ${savedPct}%`;
  }
  return formatBytesCompact(stats.optimizedBytes);
}

function replaceFileExtension(fileName: string, nextExt: string): string {
  const trimmed = (fileName || 'image').trim();
  const base = trimmed.replace(/\.[a-z0-9]{2,5}$/i, '') || 'image';
  return `${base}${nextExt}`;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((result) => resolve(result), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function decodeImageSource(
  blob: Blob,
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void; cleanup: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        width: bitmap.width,
        height: bitmap.height,
        draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
        cleanup: () => bitmap.close(),
      };
    } catch {
      // Fallback to HTMLImageElement below
    }
  }

  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        draw: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal membaca gambar untuk optimasi.'));
    };
    img.src = objectUrl;
  });
}

function detectCanvasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const imageData = ctx.getImageData(0, 0, width, height).data;
    // Sample pixels quickly (every 4th pixel for large images, every pixel for small ones)
    const pixelCount = width * height;
    const stride = pixelCount > 250_000 ? 16 : 4;
    for (let i = 3; i < imageData.length; i += stride) {
      if (imageData[i] < 252) {
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Optimizes an image Blob in the browser prior to uploading to Google Drive:
 * - Skips non-image blobs & animated GIFs so animations stay intact
 * - Downscales proportionally if exceeding `maxDimension` (never upscales)
 * - Detects alpha transparency and converts to WebP (q=0.90 for transparent sprites, q=0.84 for opaque)
 *   keeping PNG transparency 100% intact while reducing size by ~50-80%
 * - Falls back gracefully to original file if optimization does not reduce size
 */
export async function optimizeImageForDrive(
  blob: Blob,
  fileName: string,
  options: { maxDimension: number },
): Promise<ImageOptimizationResult> {
  const originalBytes = blob.size;
  const lowerMime = (blob.type || '').toLowerCase();
  const lowerName = (fileName || '').toLowerCase();

  // Never alter animated GIFs or non-image payloads
  if (
    lowerMime === 'image/gif' ||
    lowerName.endsWith('.gif') ||
    (lowerMime && !lowerMime.startsWith('image/'))
  ) {
    return {
      blob,
      fileName,
      originalBytes,
      optimizedBytes: originalBytes,
      wasOptimized: false,
      wasResized: false,
      hasTransparency: false,
    };
  }

  let decoded: Awaited<ReturnType<typeof decodeImageSource>> | null = null;
  try {
    decoded = await decodeImageSource(blob);
    const { width, height } = decoded;
    if (width <= 0 || height <= 0) {
      return {
        blob,
        fileName,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
        wasResized: false,
        hasTransparency: false,
      };
    }

    const longestSide = Math.max(width, height);
    const scale = longestSide > options.maxDimension ? options.maxDimension / longestSide : 1;
    const wasResized = scale < 1;
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;

    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      return {
        blob,
        fileName,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
        wasResized: false,
        hasTransparency: false,
      };
    }

    ctx.clearRect(0, 0, targetW, targetH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    decoded.draw(ctx, targetW, targetH);

    const mayHaveAlpha =
      lowerMime === 'image/png' ||
      lowerMime === 'image/webp' ||
      lowerMime === 'image/avif' ||
      lowerName.endsWith('.png') ||
      lowerName.endsWith('.webp') ||
      lowerName.endsWith('.avif') ||
      !lowerMime;

    const hasTransparency = mayHaveAlpha ? detectCanvasTransparency(ctx, targetW, targetH) : false;

    // Encode to WebP (preserves full alpha transparency cleanly across all modern browsers)
    const webpQuality = hasTransparency ? 0.9 : 0.84;
    let candidate = await canvasToBlob(canvas, 'image/webp', webpQuality);
    let nextExt = '.webp';

    // Graceful fallback if browser does not support WebP canvas encoding
    if (!candidate || candidate.type !== 'image/webp') {
      if (hasTransparency) {
        candidate = await canvasToBlob(canvas, 'image/png');
        nextExt = '.png';
      } else {
        candidate = await canvasToBlob(canvas, 'image/jpeg', 0.86);
        nextExt = '.jpg';
      }
    }

    if (!candidate || candidate.size <= 0) {
      return {
        blob,
        fileName,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
        wasResized: false,
        hasTransparency,
      };
    }

    // Safety guard: if we didn't shrink dimensions and encoded result isn't smaller, keep original
    if (!wasResized && candidate.size >= originalBytes) {
      return {
        blob,
        fileName,
        originalBytes,
        optimizedBytes: originalBytes,
        wasOptimized: false,
        wasResized: false,
        hasTransparency,
      };
    }

    return {
      blob: candidate,
      fileName: replaceFileExtension(fileName, nextExt),
      originalBytes,
      optimizedBytes: candidate.size,
      wasOptimized: true,
      wasResized,
      hasTransparency,
    };
  } catch {
    return {
      blob,
      fileName,
      originalBytes,
      optimizedBytes: originalBytes,
      wasOptimized: false,
      wasResized: false,
      hasTransparency: lowerMime === 'image/png' || lowerName.endsWith('.png'),
    };
  } finally {
    decoded?.cleanup();
  }
}
