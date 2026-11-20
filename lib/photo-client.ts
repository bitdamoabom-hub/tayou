// Photos in the browser before upload: re-saved as a JPEG at most 1280px on the long side (~250KB). Re-saving through a canvas
// drops the camera data (Exif: where and when it was taken); the server drops it again (lib/jpeg.ts).

export const fitSize = (w: number, h: number, max = 1280) => {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.round(w * s), h: Math.round(h * s) };
};

export async function shrinkPhoto(file: File): Promise<{ blob: Blob; w: number; h: number }> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const { w, h } = fitSize(img.width, img.height);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d')!.drawImage(img, 0, 0, w, h);
  img.close();
  const blob = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', 0.8));
  if (!blob) throw new Error('photo');
  return { blob, w, h };
}
