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
import { Download, FileText, X } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

import { fetchPlaygroundFileBlob } from '../../api'
import { useAttachmentPreviewUrl } from '../../hooks/use-attachment-preview'
import {
  formatAttachmentSize,
  isAttachmentExpired,
  isImageAttachment,
} from '../../lib'
import type { MessageAttachment } from '../../types'

type MessageAttachmentsProps = {
  attachments: MessageAttachment[]
  canRemoveAttachments?: boolean
  onRemoveAttachment?: (attachmentId: string) => void
}

function RemoveAttachmentButton({
  attachmentId,
  onRemove,
  className,
}: {
  attachmentId: string
  onRemove: (attachmentId: string) => void
  className?: string
}) {
  const { t } = useTranslation()
  return (
    <Button
      aria-label={t('Remove attachment')}
      className={cn(
        'bg-background/90 hover:bg-destructive hover:text-destructive-foreground size-6 rounded-full border p-0 shadow-xs',
        className
      )}
      onClick={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onRemove(attachmentId)
      }}
      size='icon'
      type='button'
      variant='ghost'
    >
      <X className='size-3.5' />
    </Button>
  )
}

function AttachmentImage({
  attachment,
  canRemove,
  onRemove,
}: {
  attachment: MessageAttachment
  canRemove?: boolean
  onRemove?: (attachmentId: string) => void
}) {
  const { t } = useTranslation()
  const previewUrl = useAttachmentPreviewUrl(attachment)
  const expired = isAttachmentExpired(attachment)

  return (
    <div className='group/attachment relative overflow-hidden rounded-lg border'>
      {previewUrl ? (
        <a
          className='block'
          href={previewUrl}
          rel='noreferrer'
          target='_blank'
          title={attachment.name}
        >
          <img
            alt={attachment.name}
            className='max-h-56 max-w-56 object-cover'
            src={previewUrl}
          />
        </a>
      ) : (
        <div className='text-muted-foreground flex h-24 w-32 items-center justify-center p-2 text-center text-xs'>
          {expired ? t('Attachment expired') : attachment.name}
        </div>
      )}
      {canRemove && onRemove && (
        <RemoveAttachmentButton
          attachmentId={attachment.id}
          className='absolute top-1 right-1 opacity-0 transition-opacity group-hover/attachment:opacity-100 max-md:opacity-100'
          onRemove={onRemove}
        />
      )}
    </div>
  )
}

function AttachmentFile({
  attachment,
  canRemove,
  onRemove,
}: {
  attachment: MessageAttachment
  canRemove?: boolean
  onRemove?: (attachmentId: string) => void
}) {
  const { t } = useTranslation()
  const [isDownloading, setIsDownloading] = useState(false)
  const expired = isAttachmentExpired(attachment)

  const handleDownload = async () => {
    if (expired || isDownloading) return
    setIsDownloading(true)
    let objectUrl: string | null = null
    try {
      const blob = await fetchPlaygroundFileBlob(attachment.id)
      objectUrl = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = attachment.name
      document.body.appendChild(link)
      link.click()
      link.remove()
    } catch {
      toast.error(t('Failed to download attachment'))
    } finally {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl)
      }
      setIsDownloading(false)
    }
  }

  return (
    <div className='bg-muted/40 group/attachment relative flex max-w-64 items-center gap-2 rounded-lg border px-2.5 py-2'>
      <div className='bg-background flex size-8 shrink-0 items-center justify-center rounded-md border'>
        <FileText className='text-muted-foreground size-4' />
      </div>
      <div className='min-w-0 flex-1'>
        <p className='truncate text-xs font-medium' title={attachment.name}>
          {attachment.name}
        </p>
        <p className='text-muted-foreground text-[11px]'>
          {expired
            ? t('Attachment expired')
            : formatAttachmentSize(attachment.size)}
        </p>
      </div>
      {!expired && (
        <Button
          aria-label={t('Download')}
          className='size-7 shrink-0'
          disabled={isDownloading}
          onClick={() => void handleDownload()}
          size='icon'
          type='button'
          variant='ghost'
        >
          <Download className='size-3.5' />
        </Button>
      )}
      {canRemove && onRemove && (
        <RemoveAttachmentButton
          attachmentId={attachment.id}
          onRemove={onRemove}
        />
      )}
    </div>
  )
}

export function MessageAttachments({
  attachments,
  canRemoveAttachments = false,
  onRemoveAttachment,
}: MessageAttachmentsProps) {
  if (attachments.length === 0) {
    return null
  }

  return (
    <div className='flex max-w-full flex-wrap gap-2'>
      {attachments.map((attachment) =>
        isImageAttachment(attachment) ? (
          <AttachmentImage
            attachment={attachment}
            canRemove={canRemoveAttachments}
            key={attachment.id}
            onRemove={onRemoveAttachment}
          />
        ) : (
          <AttachmentFile
            attachment={attachment}
            canRemove={canRemoveAttachments}
            key={attachment.id}
            onRemove={onRemoveAttachment}
          />
        )
      )}
    </div>
  )
}
