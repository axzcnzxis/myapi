/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/

export class ScreenshotUnsupportedError extends Error {
  constructor() {
    super('Screenshot capture is not supported')
    this.name = 'ScreenshotUnsupportedError'
  }
}

function waitForVideoFrame(video: HTMLVideoElement): Promise<void> {
  if (video.readyState >= 2 && video.videoWidth > 0) {
    return Promise.resolve()
  }

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      video.removeEventListener('loadeddata', onReady)
      video.removeEventListener('error', onError)
    }
    const onReady = () => {
      cleanup()
      resolve()
    }
    const onError = () => {
      cleanup()
      reject(new Error('Failed to load screen capture'))
    }
    video.addEventListener('loadeddata', onReady, { once: true })
    video.addEventListener('error', onError, { once: true })
  })
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Failed to encode screenshot'))
        return
      }
      resolve(blob)
    }, 'image/png')
  })
}

export async function captureScreenAsFile(): Promise<File> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices?.getDisplayMedia
  ) {
    throw new ScreenshotUnsupportedError()
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
  })

  try {
    const video = document.createElement('video')
    video.srcObject = stream
    video.muted = true
    video.playsInline = true
    await waitForVideoFrame(video)
    await video.play().catch(() => undefined)

    const width = video.videoWidth
    const height = video.videoHeight
    if (!width || !height) {
      throw new Error('Screen capture has no video frame')
    }

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      throw new Error('Canvas is unavailable')
    }
    context.drawImage(video, 0, 0, width, height)

    const blob = await canvasToBlob(canvas)
    return new File([blob], `screenshot-${Date.now()}.png`, {
      type: 'image/png',
    })
  } finally {
    for (const track of stream.getTracks()) {
      track.stop()
    }
  }
}
