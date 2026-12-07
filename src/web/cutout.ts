// Cutting out what a photo is of. The server finds it; the page shrinks the photo for it to look at, and does the cutting.

const SIDE = 1024

export async function cutOut(url: string): Promise<Blob> {
  const photo = await createImageBitmap(await (await fetch(url)).blob()), { width, height } = photo
  const small = new OffscreenCanvas(SIDE, SIDE).getContext('2d', { willReadFrequently: true })!
  small.imageSmoothingQuality = 'high'
  // A see-through picture is seen on white.
  small.fillStyle = '#fff'
  small.fillRect(0, 0, SIDE, SIDE)
  small.drawImage(photo, 0, 0, SIDE, SIDE)
  const { data } = small.getImageData(0, 0, SIDE, SIDE), n = SIDE * SIDE, rgb = new Uint8Array(n * 3)
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) rgb[i * 3 + c] = data[i * 4 + c]!

  const r = await fetch('/api/mask', { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: rgb })
  if (!r.ok) throw new Error((await r.json()).error)
  const found = new Uint8Array(await r.arrayBuffer()), mask = new ImageData(SIDE, SIDE)
  let kept = 0
  for (let i = 0; i < n; i++) { mask.data[i * 4 + 3] = found[i]!; kept += found[i]! }
  if (kept / 255 / n < 0.002) throw new Error('Could not tell what the photo is of')
  small.putImageData(mask, 0, 0)

  const full = new OffscreenCanvas(width, height).getContext('2d')!
  full.drawImage(photo, 0, 0)
  full.globalCompositeOperation = 'destination-in'
  full.imageSmoothingQuality = 'high'
  full.drawImage(small.canvas, 0, 0, width, height)
  photo.close()
  return full.canvas.convertToBlob({ type: 'image/png' })
}
