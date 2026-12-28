const LONGEST_SIDE = 1920;
const KEEP_BELOW_BYTES = 400 * 1024;

/** Shrinks a photo before it is sent. Redrawing also drops the camera's metadata, location included. */
export async function prepareImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('تعذر فتح الصورة، الملف تالف أو ليس صورة'); });
  const scale = Math.min(1, LONGEST_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  const quality = file.size < KEEP_BELOW_BYTES ? 0.92 : 0.82;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', quality));
  return blob ? new File([blob], file.name, { type: blob.type }) : file;
}
