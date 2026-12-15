export interface CropRegion {
  offsetX: number; // normalized -1..1 relative to centered frame
  offsetY: number;
  zoom: number; // 1..3
  aspect?: 'square' | 'cover';
}

const MAX_DATA_URL_LENGTH = 132000; // < 100 KB binary payload safely under Firestore limits

export async function renderCroppedCompressedImage(
  imageSrc: string,
  crop: CropRegion,
  outputSize = 360
): Promise<{ dataUrl: string; mimeType: 'image/jpeg'; byteSize: number }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('ছবি লোড করা যায়নি।'));
    el.src = imageSrc;
  });

  const isCover = crop.aspect === 'cover';
  const targetWidth = isCover ? 800 : outputSize;
  const targetHeight = isCover ? 450 : outputSize;
  const targetRatio = targetWidth / targetHeight;

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas সাপোর্ট পাওয়া যায়নি।');

  ctx.fillStyle = '#070F1E';
  ctx.fillRect(0, 0, targetWidth, targetHeight);

  // Determine maximal crop box with target aspect inside image
  const imgRatio = img.width / img.height;
  let baseCropW: number;
  let baseCropH: number;
  if (imgRatio > targetRatio) {
    baseCropH = img.height;
    baseCropW = baseCropH * targetRatio;
  } else {
    baseCropW = img.width;
    baseCropH = baseCropW / targetRatio;
  }

  const cropW = baseCropW / Math.max(1, crop.zoom);
  const cropH = baseCropH / Math.max(1, crop.zoom);
  const maxPanX = Math.max(0, (img.width - cropW) / 2);
  const maxPanY = Math.max(0, (img.height - cropH) / 2);

  const sx = Math.max(0, Math.min(img.width - cropW, img.width / 2 - cropW / 2 + crop.offsetX * maxPanX));
  const sy = Math.max(0, Math.min(img.height - cropH, img.height / 2 - cropH / 2 + crop.offsetY * maxPanY));

  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, targetWidth, targetHeight);

  let quality = 0.84;
  let dataUrl = canvas.toDataURL('image/jpeg', quality);

  while (dataUrl.length > MAX_DATA_URL_LENGTH && quality > 0.32) {
    quality -= 0.08;
    dataUrl = canvas.toDataURL('image/jpeg', quality);
  }

  if (dataUrl.length > MAX_DATA_URL_LENGTH) {
    const smallCanvas = document.createElement('canvas');
    smallCanvas.width = isCover ? 560 : 240;
    smallCanvas.height = isCover ? 315 : 240;
    const sctx = smallCanvas.getContext('2d');
    if (sctx) {
      sctx.drawImage(canvas, 0, 0, smallCanvas.width, smallCanvas.height);
      dataUrl = smallCanvas.toDataURL('image/jpeg', 0.65);
    }
  }

  const base64Length = dataUrl.split(',')[1]?.length || 0;
  const approxBytes = Math.round((base64Length * 3) / 4);

  return {
    dataUrl,
    mimeType: 'image/jpeg',
    byteSize: approxBytes,
  };
}
