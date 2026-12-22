import { describe, test, expect, vi, afterEach } from 'vitest'
import { prepareAvatar, MAX_FILE_BYTES } from '../avatarImage'

const file = (size = 10) => Object.defineProperty(new File(['x'], 'a.jpg', { type: 'image/jpeg' }), 'size', { value: size })

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function stubCanvas() {
  const ctx = { fillRect: vi.fn(), drawImage: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,AA==')
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(done => done(new Blob(['j'], { type: 'image/jpeg' })))
  return ctx
}

describe('prepareAvatar', () => {
  test('decodes upright, crops the middle square and scales to 512', async () => {
    const ctx = stubCanvas()
    const bitmap = { width: 4000, height: 3000, close: vi.fn() }
    const decode = vi.fn().mockResolvedValue(bitmap)
    vi.stubGlobal('createImageBitmap', decode)
    const input = file(12 * 1024 * 1024)

    const result = await prepareAvatar(input)

    expect(decode).toHaveBeenCalledWith(input, { imageOrientation: 'from-image' })
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 500, 0, 3000, 3000, 0, 0, 512, 512)
    expect(result.dataUrl).toMatch(/^data:image\/jpeg/)
    expect(result.blob.type).toBe('image/jpeg')
    expect(bitmap.close).toHaveBeenCalled()
  })

  test('refuses a file over 25 MB without decoding it', async () => {
    const decode = vi.fn()
    vi.stubGlobal('createImageBitmap', decode)
    await expect(prepareAvatar(file(MAX_FILE_BYTES + 1))).rejects.toThrow(/over 25 MB.*JPEG or PNG/)
    expect(decode).not.toHaveBeenCalled()
  })

  test('says so when the picture cannot be decoded', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('bad')))
    vi.stubGlobal('Image', class {
      set src(value) { queueMicrotask(() => this.onerror()) }
    })
    await expect(prepareAvatar(file())).rejects.toThrow(/Choose a JPEG or PNG file/)
  })
})
