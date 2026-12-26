/** The wiki's picture of an item, for 2D and while its model is not built yet (electron/modules/gear-pictures.ts). */
const kept = new Map<string, Promise<HTMLCanvasElement | null>>();

async function draw(cls: string): Promise<HTMLCanvasElement | null> {
  const data = await window.voidlogLocal3d?.picture(cls);
  if (!data) return null;
  const image = await createImageBitmap(new Blob([data as Uint8Array<ArrayBuffer>], { type: 'image/webp' }));
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [image.width, image.height];
  canvas.getContext('2d')!.drawImage(image, 0, 0);
  return canvas;
}

export function itemPicture(cls: string): Promise<HTMLCanvasElement | null> {
  const key = cls.toLowerCase();
  let picture = kept.get(key);
  if (!picture) {
    picture = draw(key).catch(() => null);
    kept.set(key, picture);
    // nothing now does not mean nothing later
    void picture.then((p) => p || kept.delete(key));
  }
  return picture;
}
