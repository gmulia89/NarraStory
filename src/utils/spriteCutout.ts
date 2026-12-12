const cutoutCache = new Map<string, string>();
const inflightCache = new Map<string, Promise<string>>();

/**
 * Removes uniform solid backgrounds from cel-shaded character portraits using
 * an edge-connected BFS flood fill so interior clothing/hair colors remain untouched.
 */
export function getCutoutSpriteUrl(imageUrl: string): Promise<string> {
  if (!imageUrl) return Promise.resolve('');
  if (cutoutCache.has(imageUrl)) {
    return Promise.resolve(cutoutCache.get(imageUrl)!);
  }
  if (inflightCache.has(imageUrl)) {
    return inflightCache.get(imageUrl)!;
  }

  const promise = new Promise<string>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    img.onload = () => {
      try {
        const maxH = 720;
        const scale = img.naturalHeight > maxH ? maxH / img.naturalHeight : 1;
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(imageUrl);
          return;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const imgData = ctx.getImageData(0, 0, w, h);
        const data = imgData.data;

        // Sample top-left, top-right, and top-center corners to find uniform backdrop color
        const samples = [
          [2, 2],
          [w - 3, 2],
          [Math.floor(w / 2), 2],
          [2, Math.floor(h * 0.25)],
          [w - 3, Math.floor(h * 0.25)],
        ];

        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        for (const [sx, sy] of samples) {
          const idx = (sy * w + sx) * 4;
          sumR += data[idx];
          sumG += data[idx + 1];
          sumB += data[idx + 2];
        }
        const bgR = sumR / samples.length;
        const bgG = sumG / samples.length;
        const bgB = sumB / samples.length;

        // Verify corners are actually reasonably uniform; otherwise don't destructively key
        let maxCornerDrift = 0;
        for (const [sx, sy] of samples) {
          const idx = (sy * w + sx) * 4;
          const dist = Math.hypot(data[idx] - bgR, data[idx + 1] - bgG, data[idx + 2] - bgB);
          if (dist > maxCornerDrift) maxCornerDrift = dist;
        }
        if (maxCornerDrift > 42) {
          cutoutCache.set(imageUrl, imageUrl);
          resolve(imageUrl);
          return;
        }

        const total = w * h;
        const visited = new Uint8Array(total);
        const removed = new Uint8Array(total);
        const queue = new Int32Array(total);
        let head = 0;
        let tail = 0;

        const hardTolerance = 44;

        const colorDist = (pixelIdx: number) => {
          const di = pixelIdx * 4;
          const dr = data[di] - bgR;
          const dg = data[di + 1] - bgG;
          const db = data[di + 2] - bgB;
          return Math.sqrt(dr * dr + dg * dg + db * db);
        };

        const enqueueIfBg = (x: number, y: number) => {
          if (x < 0 || x >= w || y < 0 || y >= h) return;
          const p = y * w + x;
          if (visited[p]) return;
          visited[p] = 1;
          if (colorDist(p) <= hardTolerance) {
            removed[p] = 1;
            queue[tail++] = p;
          }
        };

        // Seed from all outer edges
        for (let x = 0; x < w; x++) {
          enqueueIfBg(x, 0);
          enqueueIfBg(x, h - 1);
        }
        for (let y = 0; y < h; y++) {
          enqueueIfBg(0, y);
          enqueueIfBg(w - 1, y);
        }

        while (head < tail) {
          const p = queue[head++];
          const x = p % w;
          const y = (p - x) / w;
          if (x > 0) enqueueIfBg(x - 1, y);
          if (x < w - 1) enqueueIfBg(x + 1, y);
          if (y > 0) enqueueIfBg(x, y - 1);
          if (y < h - 1) enqueueIfBg(x, y + 1);
        }

        // Apply transparency and 1px soft edge anti-aliasing around the silhouette
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const p = y * w + x;
            const di = p * 4;
            if (removed[p]) {
              data[di + 3] = 0;
            } else {
              // Check if adjacent to removed background for gentle feathering
              let removedNeighbors = 0;
              if (x > 0 && removed[p - 1]) removedNeighbors++;
              if (x < w - 1 && removed[p + 1]) removedNeighbors++;
              if (y > 0 && removed[p - w]) removedNeighbors++;
              if (y < h - 1 && removed[p + w]) removedNeighbors++;

              if (removedNeighbors > 0) {
                const dist = colorDist(p);
                if (dist < 76) {
                  const alphaFactor = Math.max(0, Math.min(1, (dist - 36) / 40));
                  data[di + 3] = Math.round(data[di + 3] * alphaFactor);
                }
              }
            }
          }
        }

        ctx.putImageData(imgData, 0, 0);
        const outUrl = canvas.toDataURL('image/png');
        cutoutCache.set(imageUrl, outUrl);
        resolve(outUrl);
      } catch {
        resolve(imageUrl);
      }
    };

    img.onerror = () => resolve(imageUrl);
    img.src = imageUrl;
  }).finally(() => {
    inflightCache.delete(imageUrl);
  });

  inflightCache.set(imageUrl, promise);
  return promise;
}
