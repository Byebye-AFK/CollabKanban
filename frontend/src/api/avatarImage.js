// ── Preparing a chosen picture ───────────────────────────────
// Phone photos are far larger than the server's 2 MB limit, so the
// browser decodes the file (upright), crops the middle square, scales it
// to 512×512 and exports a JPEG, and that is what gets uploaded.
// The production CSP has no `blob:` in img-src, so no object URLs here.

export const MAX_FILE_BYTES = 25 * 1024 * 1024
export const AVATAR_PIXELS = 512

const UNREADABLE =
  "Couldn't read that picture. Choose a JPEG or PNG file. HEIC photos from some phones don't work."
const TOO_LARGE = 'That file is over 25 MB. Choose a smaller JPEG or PNG picture.'

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** An <img> applies the photo's orientation itself when drawn. */
async function decodeWithImage(file) {
  const src = await readAsDataUrl(file)
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('decode failed'))
    img.src = src
  })
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      // Older browsers reject the option; try the <img> route.
    }
  }
  return decodeWithImage(file)
}

function draw(image) {
  const width = image.naturalWidth || image.width
  const height = image.naturalHeight || image.height
  if (!width || !height) throw new Error('empty image')
  const side = Math.min(width, height)
  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_PIXELS
  canvas.height = AVATAR_PIXELS
  const ctx = canvas.getContext('2d')
  // JPEG has no transparency; without this a clear PNG turns black.
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, AVATAR_PIXELS, AVATAR_PIXELS)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, AVATAR_PIXELS, AVATAR_PIXELS)
  return canvas
}

/**
 * @param {File} file
 * @returns {Promise<{blob: Blob, dataUrl: string}>} the square JPEG, and
 *   the same as a data: URL to preview. Rejects with a user-facing message.
 */
export async function prepareAvatar(file) {
  if (file.size > MAX_FILE_BYTES) throw new Error(TOO_LARGE)
  try {
    const image = await decode(file)
    const canvas = draw(image)
    image.close?.()
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9)
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.9))
    if (!blob) throw new Error('export failed')
    return { blob, dataUrl }
  } catch {
    throw new Error(UNREADABLE)
  }
}
