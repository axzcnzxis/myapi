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
import { useEffect, useState } from 'react'

import { fetchPlaygroundFileBlob } from '../api'
import {
  isAttachmentExpired,
  isImageAttachment,
} from '../lib/attachments/attachment-utils'
import type { MessageAttachment } from '../types'

/**
 * Load an authenticated image attachment as an object URL for preview.
 * Returns null while loading, when unavailable, or when the attachment expired.
 */
export function useAttachmentPreviewUrl(
  attachment: MessageAttachment | undefined,
  enabled: boolean = true
): string | null {
  const [blobUrl, setBlobUrl] = useState<string | null>(null)

  const attachmentId = attachment?.id
  const attachmentKey = attachment
    ? `${attachment.id}:${attachment.mime}:${attachment.createdAt ?? ''}`
    : ''
  const attachmentIsImage = attachment
    ? isImageAttachment(attachment)
    : false
  const attachmentExpired = attachment
    ? isAttachmentExpired(attachment)
    : true

  useEffect(() => {
    if (
      !attachmentId ||
      !enabled ||
      !attachmentIsImage ||
      attachmentExpired
    ) {
      setBlobUrl(null)
      return
    }

    const controller = new AbortController()
    let objectUrl: string | null = null
    setBlobUrl(null)

    fetchPlaygroundFileBlob(attachmentId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return
        objectUrl = URL.createObjectURL(blob)
        setBlobUrl(objectUrl)
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setBlobUrl(null)
        }
      })

    return () => {
      controller.abort()
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
    }
    // attachmentKey encodes the attachment fields the request depends on.
  }, [attachmentKey, attachmentId, attachmentIsImage, attachmentExpired, enabled])

  return blobUrl
}
