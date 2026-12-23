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
/* eslint-disable react-refresh/only-export-components */
'use client'

import type { ChatStatus, FileUIPart } from 'ai'
import {
  ImageIcon,
  Loader2Icon,
  MicIcon,
  PaperclipIcon,
  PlusIcon,
  SendIcon,
  SquareIcon,
  XIcon,
} from 'lucide-react'
import { nanoid } from 'nanoid'
import {
  type ChangeEvent,
  type ChangeEventHandler,
  Children,
  type ClipboardEventHandler,
  type ComponentProps,
  createContext,
  type FormEvent,
  type FormEventHandler,
  Fragment,
  type HTMLAttributes,
  type KeyboardEventHandler,
  type PropsWithChildren,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { cn } from '@/lib/utils'

// ============================================================================
// Provider Context & Types
// ============================================================================

export type PromptInputUploadedFile = {
  id: string
  url: string
  filename: string
  mediaType: string
  size?: number
  kind?: string
  createdAt?: number
}

export type PromptInputUploadContext = {
  accept?: string[]
  multiple?: boolean
  maxFiles?: number
  maxFileSize?: number
  capture?: 'user' | 'environment' | boolean
}

export type PromptInputFile = FileUIPart & {
  id: string
  /** Local object URL for authenticated previews (never persisted). */
  previewUrl?: string
  size?: number
  kind?: string
  createdAt?: number
  status?: 'uploading'
}

export type PromptInputUploadHandler = (
  file: File,
  kind: string
) => Promise<PromptInputUploadedFile>

export type AttachmentsContext = {
  files: PromptInputFile[]
  add: (files: File[] | FileList, kind?: string) => void
  remove: (id: string) => void
  clear: () => void
  openFileDialog: (kind?: string) => void
  fileInputRef: RefObject<HTMLInputElement | null>
  isUploading: boolean
}

export type TextInputContext = {
  value: string
  setInput: (v: string) => void
  clear: () => void
}

export type PromptInputControllerProps = {
  textInput: TextInputContext
  attachments: AttachmentsContext
  /** INTERNAL: Allows PromptInput to register its file textInput + "open" callback */
  __registerFileInput: (
    ref: RefObject<HTMLInputElement | null>,
    open: (kind?: string) => void
  ) => void
}

function normalizeAcceptPatterns(accept?: string | string[]): string[] {
  if (!accept) return []
  const values = Array.isArray(accept) ? accept : accept.split(',')
  return values.map((value) => value.trim()).filter(Boolean)
}

function matchesAcceptPatterns(file: File, patterns: string[]): boolean {
  if (patterns.length === 0) return true
  if (!file.type) return true
  const mime = file.type.toLowerCase()
  return patterns.some((pattern) => {
    const candidate = pattern.trim().toLowerCase()
    if (!candidate) return false
    if (candidate === '*/*') return true
    if (candidate.endsWith('/*')) {
      return mime.startsWith(candidate.slice(0, -1))
    }
    return mime === candidate
  })
}

function revokeObjectUrl(url?: string): void {
  if (url && url.startsWith('blob:')) {
    URL.revokeObjectURL(url)
  }
}

const PromptInputController = createContext<PromptInputControllerProps | null>(
  null
)
const ProviderAttachmentsContext = createContext<AttachmentsContext | null>(
  null
)

export const usePromptInputController = () => {
  const ctx = useContext(PromptInputController)
  if (!ctx) {
    throw new Error(
      'Wrap your component inside <PromptInputProvider> to use usePromptInputController().'
    )
  }
  return ctx
}

// Optional variants (do NOT throw). Useful for dual-mode components.
const useOptionalPromptInputController = () => useContext(PromptInputController)

export const useProviderAttachments = () => {
  const ctx = useContext(ProviderAttachmentsContext)
  if (!ctx) {
    throw new Error(
      'Wrap your component inside <PromptInputProvider> to use useProviderAttachments().'
    )
  }
  return ctx
}

const useOptionalProviderAttachments = () =>
  useContext(ProviderAttachmentsContext)

export type PromptInputProviderProps = PropsWithChildren<{
  initialInput?: string
  uploadHandler?: PromptInputUploadHandler
  defaultUploadKind?: string
  onUploadError?: (error: unknown, file: File, kind: string) => void
}>

/**
 * Optional global provider that lifts PromptInput state outside of PromptInput.
 * If you don't use it, PromptInput stays fully self-managed.
 */
export function PromptInputProvider({
  initialInput: initialTextInput = '',
  uploadHandler,
  defaultUploadKind = 'uploadFile',
  onUploadError,
  children,
}: PromptInputProviderProps) {
  // ----- textInput state
  const [textInput, setTextInput] = useState(initialTextInput)
  const clearInput = useCallback(() => setTextInput(''), [])

  // ----- attachments state (global when wrapped)
  const [attachements, setAttachements] = useState<PromptInputFile[]>([])
  const itemsRef = useRef<PromptInputFile[]>([])
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const openRef = useRef<(kind?: string) => void>(() => {})
  const mountedRef = useRef(true)

  useEffect(
    () => () => {
      mountedRef.current = false
      for (const item of itemsRef.current) {
        revokeObjectUrl(item.url)
        revokeObjectUrl(item.previewUrl)
      }
    },
    []
  )

  const updateAttachements = useCallback(
    (updater: (prev: PromptInputFile[]) => PromptInputFile[]) => {
      const next = updater(itemsRef.current)
      itemsRef.current = next
      setAttachements(next)
    },
    []
  )

  const add = useCallback(
    (files: File[] | FileList, kind = defaultUploadKind) => {
      const incoming = [...files]
      if (incoming.length === 0) return

      const placeholders: PromptInputFile[] = incoming.map((file) => ({
        id: nanoid(),
        type: 'file' as const,
        url: '',
        previewUrl: URL.createObjectURL(file),
        mediaType: file.type,
        filename: file.name,
        size: file.size,
        kind,
        createdAt: Math.floor(Date.now() / 1000),
        status: 'uploading',
      }))

      updateAttachements((prev) => [...prev, ...placeholders])

      incoming.forEach((file, index) => {
        const placeholder = placeholders[index]
        if (!uploadHandler) {
          updateAttachements((prev) =>
            prev.map((item) =>
              item.id === placeholder.id
                ? { ...item, url: item.previewUrl ?? '', status: undefined }
                : item
            )
          )
          return
        }

        uploadHandler(file, kind)
          .then((uploaded) => {
            if (!mountedRef.current) return
            updateAttachements((prev) => {
              const exists = prev.some((item) => item.id === placeholder.id)
              if (!exists) {
                revokeObjectUrl(placeholder.previewUrl)
                return prev
              }
              return prev.map((item) =>
                item.id === placeholder.id
                  ? {
                      ...item,
                      id: uploaded.id || item.id,
                      url: uploaded.url,
                      filename: uploaded.filename || item.filename,
                      mediaType: uploaded.mediaType || item.mediaType,
                      size: uploaded.size ?? item.size,
                      kind: uploaded.kind ?? kind,
                      createdAt:
                        uploaded.createdAt ??
                        Math.floor(Date.now() / 1000),
                      status: undefined,
                    }
                  : item
              )
            })
          })
          .catch((error: unknown) => {
            if (!mountedRef.current) return
            revokeObjectUrl(placeholder.previewUrl)
            updateAttachements((prev) =>
              prev.filter((item) => item.id !== placeholder.id)
            )
            onUploadError?.(error, file, kind)
          })
      })
    },
    [defaultUploadKind, onUploadError, updateAttachements, uploadHandler]
  )

  const remove = useCallback(
    (id: string) => {
      updateAttachements((prev) => {
        const found = prev.find((f) => f.id === id)
        revokeObjectUrl(found?.url)
        revokeObjectUrl(found?.previewUrl)
        return prev.filter((f) => f.id !== id)
      })
    },
    [updateAttachements]
  )

  const clear = useCallback(() => {
    updateAttachements((prev) => {
      for (const f of prev) {
        revokeObjectUrl(f.url)
        revokeObjectUrl(f.previewUrl)
      }
      return []
    })
  }, [updateAttachements])

  const openFileDialog = useCallback((kind?: string) => {
    openRef.current?.(kind)
  }, [])

  const isUploading = attachements.some((file) => file.status === 'uploading')

  const attachments = useMemo<AttachmentsContext>(
    () => ({
      files: attachements,
      add,
      remove,
      clear,
      openFileDialog,
      fileInputRef,
      isUploading,
    }),
    [attachements, add, remove, clear, openFileDialog, isUploading]
  )

  const __registerFileInput = useCallback(
    (ref: RefObject<HTMLInputElement | null>, open: (kind?: string) => void) => {
      fileInputRef.current = ref.current
      openRef.current = open
    },
    []
  )

  const controller = useMemo<PromptInputControllerProps>(
    () => ({
      textInput: {
        value: textInput,
        setInput: setTextInput,
        clear: clearInput,
      },
      attachments,
      __registerFileInput,
    }),
    [textInput, clearInput, attachments, __registerFileInput]
  )

  return (
    <PromptInputController.Provider value={controller}>
      <ProviderAttachmentsContext.Provider value={attachments}>
        {children}
      </ProviderAttachmentsContext.Provider>
    </PromptInputController.Provider>
  )
}

// ============================================================================
// Component Context & Hooks
// ============================================================================

const LocalAttachmentsContext = createContext<AttachmentsContext | null>(null)

export const usePromptInputAttachments = () => {
  // Dual-mode: prefer provider if present, otherwise use local
  const provider = useOptionalProviderAttachments()
  const local = useContext(LocalAttachmentsContext)
  const context = provider ?? local
  if (!context) {
    throw new Error(
      'usePromptInputAttachments must be used within a PromptInput or PromptInputProvider'
    )
  }
  return context
}

export type PromptInputAttachmentProps = HTMLAttributes<HTMLDivElement> & {
  data: PromptInputFile
  className?: string
}

export function PromptInputAttachment({
  data,
  className,
  ...props
}: PromptInputAttachmentProps) {
  const { t } = useTranslation()
  const attachments = usePromptInputAttachments()

  const filename = data.filename || ''
  const isUploading = data.status === 'uploading'
  const previewSrc = data.previewUrl ?? data.url

  const mediaType =
    data.mediaType?.startsWith('image/') && previewSrc ? 'image' : 'file'
  const isImage = mediaType === 'image'

  const attachmentLabel =
    filename || (isImage ? t('Image') : t('Attachment'))

  let thumbnail: ReactNode
  if (isUploading) {
    thumbnail = (
      <Loader2Icon className='text-muted-foreground size-3 animate-spin' />
    )
  } else if (isImage) {
    thumbnail = (
      <img
        alt={filename || t('Attachment')}
        className='size-5 object-cover'
        height={20}
        src={previewSrc}
        width={20}
      />
    )
  } else {
    thumbnail = (
      <div className='text-muted-foreground flex size-5 items-center justify-center'>
        <PaperclipIcon className='size-3' />
      </div>
    )
  }

  return (
    <PromptInputHoverCard>
      <PromptInputHoverCardTrigger
        render={
          <div
            className={cn(
              'group border-border hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50 relative flex h-8 cursor-default items-center gap-1.5 rounded-md border px-1.5 text-sm font-medium transition-all select-none',
              className
            )}
            key={data.id}
            {...props}
          />
        }
      >
        <div className='relative size-5 shrink-0'>
          <div className='bg-background absolute inset-0 flex size-5 items-center justify-center overflow-hidden rounded transition-opacity group-hover:opacity-0'>
            {thumbnail}
          </div>
          <Button
            aria-label={t('Remove attachment')}
            className='absolute inset-0 size-5 cursor-pointer rounded p-0 opacity-0 transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 [&>svg]:size-2.5'
            onClick={(e) => {
              e.stopPropagation()
              attachments.remove(data.id)
            }}
            type='button'
            variant='ghost'
          >
            <XIcon />
            <span className='sr-only'>{t('Remove')}</span>
          </Button>
        </div>

        <span className='flex-1 truncate'>{attachmentLabel}</span>
      </PromptInputHoverCardTrigger>
      <PromptInputHoverCardContent className='w-auto p-2'>
        <div className='w-auto space-y-3'>
          {isImage && !isUploading && (
            <div className='flex max-h-96 w-96 items-center justify-center overflow-hidden rounded-md border'>
              <img
                alt={filename || t('Attachment')}
                className='max-h-full max-w-full object-contain'
                height={384}
                src={previewSrc}
                width={448}
              />
            </div>
          )}
          <div className='flex items-center gap-2.5'>
            <div className='min-w-0 flex-1 space-y-1 px-0.5'>
              <h4 className='truncate text-sm leading-none font-semibold'>
                {filename || (isImage ? t('Image') : t('Attachment'))}
              </h4>
              {data.mediaType && (
                <p className='text-muted-foreground truncate font-mono text-xs'>
                  {data.mediaType}
                </p>
              )}
            </div>
          </div>
        </div>
      </PromptInputHoverCardContent>
    </PromptInputHoverCard>
  )
}

export type PromptInputAttachmentsProps = Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> & {
  children: (attachment: PromptInputFile) => ReactNode
}

export function PromptInputAttachments({
  children,
}: PromptInputAttachmentsProps) {
  const attachments = usePromptInputAttachments()

  if (!attachments.files.length) {
    return null
  }

  return attachments.files.map((file) => (
    <Fragment key={file.id}>{children(file)}</Fragment>
  ))
}

export type PromptInputActionAddAttachmentsProps = ComponentProps<
  typeof DropdownMenuItem
> & {
  label?: string
}

export const PromptInputActionAddAttachments = ({
  label,
  ...props
}: PromptInputActionAddAttachmentsProps) => {
  const { t } = useTranslation()
  const resolvedLabel = label ?? t('Add photos or files')
  const attachments = usePromptInputAttachments()

  return (
    <DropdownMenuItem
      {...props}
      onSelect={(e) => {
        e.preventDefault()
        attachments.openFileDialog()
      }}
    >
      <ImageIcon className='mr-2 size-4' /> {resolvedLabel}
    </DropdownMenuItem>
  )
}

export type PromptInputMessage = {
  text?: string
  files?: PromptInputFile[]
}

export type PromptInputProps = Omit<
  HTMLAttributes<HTMLFormElement>,
  'onSubmit' | 'onError'
> & {
  accept?: string | string[]
  multiple?: boolean
  capture?: 'user' | 'environment' | boolean
  uploadHandler?: PromptInputUploadHandler
  uploadContexts?: Record<string, PromptInputUploadContext>
  defaultUploadKind?: string
  onUploadError?: (error: unknown, file: File, kind: string) => void
  // When true, accepts drops anywhere on document. Default false (opt-in).
  globalDrop?: boolean
  // Render a hidden input with given name and keep it in sync for native form posts. Default false.
  syncHiddenInput?: boolean
  // Minimal constraints
  maxFiles?: number
  maxFileSize?: number // bytes
  onError?: (err: {
    code: 'max_files' | 'max_file_size' | 'accept' | 'uploading'
    message: string
  }) => void
  onSubmit: (
    message: PromptInputMessage,
    event: FormEvent<HTMLFormElement>
  ) => void | Promise<void>
  /**
   * Optional className applied to the inner InputGroup wrapper
   * (useful for layout or semantic radius utilities such as rounded-xl).
   */
  groupClassName?: string
}

export const PromptInput = ({
  className,
  groupClassName,
  accept,
  multiple,
  capture,
  uploadHandler,
  uploadContexts,
  defaultUploadKind = 'uploadFile',
  onUploadError,
  globalDrop,
  syncHiddenInput,
  maxFiles,
  maxFileSize,
  onError,
  onSubmit,
  children,
  ...props
}: PromptInputProps) => {
  const { t } = useTranslation()
  // Try to use a provider controller if present
  const controller = useOptionalPromptInputController()
  const usingProvider = !!controller

  // Refs
  const inputRef = useRef<HTMLInputElement | null>(null)
  const anchorRef = useRef<HTMLSpanElement>(null)
  const formRef = useRef<HTMLFormElement | null>(null)
  const pendingKindRef = useRef(defaultUploadKind)
  const mountedRef = useRef(true)

  useEffect(
    () => () => {
      mountedRef.current = false
    },
    []
  )

  // Find nearest form to scope drag & drop
  useEffect(() => {
    const root = anchorRef.current?.closest('form')
    if (root instanceof HTMLFormElement) {
      formRef.current = root
    }
  }, [])

  // ----- Local attachments (only used when no provider)
  const [items, setItems] = useState<PromptInputFile[]>([])
  const itemsRef = useRef<PromptInputFile[]>([])
  const files = usingProvider ? controller.attachments.files : items

  const updateItems = useCallback(
    (updater: (prev: PromptInputFile[]) => PromptInputFile[]) => {
      const next = updater(itemsRef.current)
      itemsRef.current = next
      setItems(next)
    },
    []
  )

  const getContext = useCallback(
    (kind: string) => {
      const configured = uploadContexts?.[kind]
      return {
        accept: configured?.accept ?? normalizeAcceptPatterns(accept),
        multiple: configured?.multiple ?? multiple,
        maxFiles: configured?.maxFiles ?? maxFiles,
        maxFileSize:
          configured?.maxFileSize !== undefined
            ? configured.maxFileSize * 1024 * 1024
            : maxFileSize,
        capture: configured?.capture ?? capture,
      }
    },
    [accept, capture, maxFileSize, maxFiles, multiple, uploadContexts]
  )

  const openFileDialogLocal = useCallback(
    (kind?: string) => {
      const resolvedKind = kind ?? defaultUploadKind
      pendingKindRef.current = resolvedKind
      const context = getContext(resolvedKind)
      const input = inputRef.current
      if (!input) return
      input.accept = context.accept.join(',')
      input.multiple = Boolean(context.multiple)
      if (context.capture) {
        input.setAttribute(
          'capture',
          typeof context.capture === 'string' ? context.capture : ''
        )
      } else {
        input.removeAttribute('capture')
      }
      input.value = ''
      input.click()
    },
    [defaultUploadKind, getContext]
  )

  const addLocal = useCallback(
    (fileList: File[] | FileList, kind = pendingKindRef.current) => {
      const context = getContext(kind)
      const incoming = [...fileList]
      if (incoming.length === 0) return

      const accepted = incoming.filter((f) =>
        matchesAcceptPatterns(f, context.accept)
      )
      if (accepted.length < incoming.length) {
        onError?.({
          code: 'accept',
          message: t('Some files do not match the accepted types.'),
        })
      }
      if (accepted.length === 0) return

      const withinSize = (f: File) =>
        context.maxFileSize ? f.size <= context.maxFileSize : true
      const sized = accepted.filter(withinSize)
      if (sized.length < accepted.length) {
        onError?.({
          code: 'max_file_size',
          message: t('Some files exceed the maximum size.'),
        })
      }
      if (sized.length === 0) return

      const currentCount = itemsRef.current.filter(
        (item) => item.kind === kind
      ).length
      const capacity =
        typeof context.maxFiles === 'number'
          ? Math.max(0, context.maxFiles - currentCount)
          : undefined
      const capped =
        typeof capacity === 'number' ? sized.slice(0, capacity) : sized
      if (typeof capacity === 'number' && sized.length > capacity) {
        onError?.({
          code: 'max_files',
          message: t('Too many files. Some were not added.'),
        })
      }
      if (capped.length === 0) return

      const placeholders: PromptInputFile[] = capped.map((file) => ({
        id: nanoid(),
        type: 'file' as const,
        url: '',
        previewUrl: URL.createObjectURL(file),
        mediaType: file.type,
        filename: file.name,
        size: file.size,
        kind,
        createdAt: Math.floor(Date.now() / 1000),
        status: 'uploading',
      }))

      updateItems((prev) => [...prev, ...placeholders])

      capped.forEach((file, index) => {
        const placeholder = placeholders[index]
        if (!uploadHandler) {
          updateItems((prev) =>
            prev.map((item) =>
              item.id === placeholder.id
                ? { ...item, url: item.previewUrl ?? '', status: undefined }
                : item
            )
          )
          return
        }

        uploadHandler(file, kind)
          .then((uploaded) => {
            if (!mountedRef.current) return
            updateItems((prev) => {
              const exists = prev.some((item) => item.id === placeholder.id)
              if (!exists) {
                revokeObjectUrl(placeholder.previewUrl)
                return prev
              }
              return prev.map((item) =>
                item.id === placeholder.id
                  ? {
                      ...item,
                      id: uploaded.id || item.id,
                      url: uploaded.url,
                      filename: uploaded.filename || item.filename,
                      mediaType: uploaded.mediaType || item.mediaType,
                      size: uploaded.size ?? item.size,
                      kind: uploaded.kind ?? kind,
                      createdAt:
                        uploaded.createdAt ??
                        Math.floor(Date.now() / 1000),
                      status: undefined,
                    }
                  : item
              )
            })
          })
          .catch((error: unknown) => {
            if (!mountedRef.current) return
            revokeObjectUrl(placeholder.previewUrl)
            updateItems((prev) =>
              prev.filter((item) => item.id !== placeholder.id)
            )
            onUploadError?.(error, file, kind)
          })
      })
    },
    [getContext, onError, onUploadError, t, updateItems, uploadHandler]
  )

  const add = useMemo(
    () =>
      controller
        ? (files: File[] | FileList, kind?: string) =>
            controller.attachments.add(files, kind)
        : addLocal,
    [controller, addLocal]
  )

  const remove = useMemo(
    () =>
      controller
        ? (id: string) => controller.attachments.remove(id)
        : (id: string) =>
            updateItems((prev) => {
              const found = prev.find((file) => file.id === id)
              revokeObjectUrl(found?.url)
              revokeObjectUrl(found?.previewUrl)
              return prev.filter((file) => file.id !== id)
            }),
    [controller, updateItems]
  )

  const clear = useMemo(
    () =>
      controller
        ? () => controller.attachments.clear()
        : () =>
            updateItems((prev) => {
              for (const file of prev) {
                revokeObjectUrl(file.url)
                revokeObjectUrl(file.previewUrl)
              }
              return []
            }),
    [controller, updateItems]
  )

  const openFileDialog = useMemo(
    () =>
      controller
        ? (kind?: string) => controller.attachments.openFileDialog(kind)
        : openFileDialogLocal,
    [controller, openFileDialogLocal]
  )

  // Let provider know about our hidden file input so external menus can call openFileDialog()
  useEffect(() => {
    if (!usingProvider) return
    controller.__registerFileInput(inputRef, (kind?: string) => {
      const resolvedKind = kind ?? defaultUploadKind
      pendingKindRef.current = resolvedKind
      const context = getContext(resolvedKind)
      const input = inputRef.current
      if (!input) return
      input.accept = context.accept.join(',')
      input.multiple = Boolean(context.multiple)
      if (context.capture) {
        input.setAttribute(
          'capture',
          typeof context.capture === 'string' ? context.capture : ''
        )
      } else {
        input.removeAttribute('capture')
      }
      input.value = ''
      input.click()
    })
  }, [usingProvider, controller, defaultUploadKind, getContext])

  // Note: File input cannot be programmatically set for security reasons
  // The syncHiddenInput prop is no longer functional
  useEffect(() => {
    if (syncHiddenInput && inputRef.current && files.length === 0) {
      inputRef.current.value = ''
    }
  }, [files, syncHiddenInput])

  // Attach drop handlers on nearest form and document (opt-in)
  useEffect(() => {
    const form = formRef.current
    if (!form) return

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
      }
    }
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
      }
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        add(e.dataTransfer.files, defaultUploadKind)
      }
    }
    form.addEventListener('dragover', onDragOver)
    form.addEventListener('drop', onDrop)
    return () => {
      form.removeEventListener('dragover', onDragOver)
      form.removeEventListener('drop', onDrop)
    }
  }, [add, defaultUploadKind])

  useEffect(() => {
    if (!globalDrop) return

    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
      }
    }
    const onDrop = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault()
      }
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        add(e.dataTransfer.files, defaultUploadKind)
      }
    }
    document.addEventListener('dragover', onDragOver)
    document.addEventListener('drop', onDrop)
    return () => {
      document.removeEventListener('dragover', onDragOver)
      document.removeEventListener('drop', onDrop)
    }
  }, [add, defaultUploadKind, globalDrop])

  useEffect(
    () => () => {
      if (!usingProvider) {
        for (const f of itemsRef.current) {
          revokeObjectUrl(f.url)
          revokeObjectUrl(f.previewUrl)
        }
      }
    },
    [usingProvider]
  )

  const handleChange: ChangeEventHandler<HTMLInputElement> = (event) => {
    if (event.currentTarget.files) {
      add(event.currentTarget.files, pendingKindRef.current)
      event.currentTarget.value = ''
    }
  }

  const isUploading = files.some((file) => file.status === 'uploading')

  const ctx = useMemo<AttachmentsContext>(
    () => ({
      files: files.map((item) => ({ ...item, id: item.id })),
      add,
      remove,
      clear,
      openFileDialog,
      fileInputRef: inputRef,
      isUploading,
    }),
    [files, add, remove, clear, openFileDialog, isUploading]
  )

  const handleSubmit: FormEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault()

    const form = event.currentTarget
    const text = usingProvider
      ? controller.textInput.value
      : (() => {
          const formData = new FormData(form)
          return (formData.get('message') as string) || ''
        })()

    if (files.some((file) => file.status === 'uploading')) {
      onError?.({
        code: 'uploading',
        message: t('Please wait for uploads to finish.'),
      })
      return
    }

    const submitFiles = files.filter((file) => file.status !== 'uploading')

    // Reset form immediately after capturing text to avoid race condition
    // where user input during async submission would be lost
    if (!usingProvider) {
      form.reset()
    }

    try {
      const result = onSubmit({ text, files: submitFiles }, event)

      // Handle both sync and async onSubmit
      if (result instanceof Promise) {
        result
          .then(() => {
            clear()
            if (usingProvider) {
              controller.textInput.clear()
            }
          })
          .catch(() => {
            // Don't clear on error - user may want to retry
          })
      } else {
        // Sync function completed without throwing, clear attachments
        clear()
        if (usingProvider) {
          controller.textInput.clear()
        }
      }
    } catch {
      // Don't clear on error - user may want to retry
    }
  }

  const acceptPatterns = normalizeAcceptPatterns(accept)

  // Render with or without local provider
  const inner = (
    <>
      <span aria-hidden='true' className='hidden' ref={anchorRef} />
      <input
        accept={acceptPatterns.join(',')}
        aria-label={t('Upload files')}
        capture={capture}
        className='hidden'
        multiple={multiple}
        onChange={handleChange}
        ref={inputRef}
        title={t('Upload files')}
        type='file'
      />
      <form
        className={cn('w-full', className)}
        onSubmit={handleSubmit}
        {...props}
      >
        <InputGroup className={groupClassName}>{children}</InputGroup>
      </form>
    </>
  )

  return usingProvider ? (
    inner
  ) : (
    <LocalAttachmentsContext.Provider value={ctx}>
      {inner}
    </LocalAttachmentsContext.Provider>
  )
}

export type PromptInputBodyProps = HTMLAttributes<HTMLDivElement>

export const PromptInputBody = ({
  className,
  ...props
}: PromptInputBodyProps) => (
  <div className={cn('contents', className)} {...props} />
)

export type PromptInputTextareaProps = ComponentProps<typeof InputGroupTextarea>

export const PromptInputTextarea = ({
  onChange,
  className,
  placeholder,
  ...props
}: PromptInputTextareaProps) => {
  const { t } = useTranslation()
  const controller = useOptionalPromptInputController()
  const attachments = usePromptInputAttachments()
  const resolvedPlaceholder = placeholder ?? t('What would you like to know?')
  const [isComposing, setIsComposing] = useState(false)

  const handleKeyDown: KeyboardEventHandler<HTMLTextAreaElement> = (e) => {
    if (e.key === 'Enter') {
      if (isComposing || e.nativeEvent.isComposing) {
        return
      }
      if (e.shiftKey) {
        return
      }
      e.preventDefault()
      e.currentTarget.form?.requestSubmit()
    }

    // Remove last attachment when Backspace is pressed and textarea is empty
    if (
      e.key === 'Backspace' &&
      e.currentTarget.value === '' &&
      attachments.files.length > 0
    ) {
      e.preventDefault()
      const lastAttachment =
        attachments.files.length > 0 ? attachments.files.at(-1) : undefined
      if (lastAttachment) {
        attachments.remove(lastAttachment.id)
      }
    }
  }

  const handlePaste: ClipboardEventHandler<HTMLTextAreaElement> = (event) => {
    const items = event.clipboardData?.items

    if (!items) {
      return
    }

    const files: File[] = []

    for (const item of items) {
      if (item.kind === 'file') {
        const file = item.getAsFile()
        if (file) {
          files.push(file)
        }
      }
    }

    if (files.length > 0) {
      event.preventDefault()
      attachments.add(files, 'uploadFile')
    }
  }

  const controlledProps = controller
    ? {
        value: controller.textInput.value,
        onChange: (e: ChangeEvent<HTMLTextAreaElement>) => {
          controller.textInput.setInput(e.currentTarget.value)
          onChange?.(e)
        },
      }
    : {
        onChange,
      }

  return (
    <InputGroupTextarea
      className={cn('field-sizing-content max-h-48 min-h-16 break-all', className)}
      name='message'
      onCompositionEnd={() => setIsComposing(false)}
      onCompositionStart={() => setIsComposing(true)}
      onKeyDown={handleKeyDown}
      onPaste={handlePaste}
      placeholder={resolvedPlaceholder}
      {...props}
      {...controlledProps}
    />
  )
}

export type PromptInputHeaderProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  'align'
>

export const PromptInputHeader = ({
  className,
  ...props
}: PromptInputHeaderProps) => (
  <InputGroupAddon
    align='block-end'
    className={cn('order-first flex-wrap gap-1', className)}
    {...props}
  />
)

export type PromptInputFooterProps = Omit<
  ComponentProps<typeof InputGroupAddon>,
  'align'
>

export const PromptInputFooter = ({
  className,
  ...props
}: PromptInputFooterProps) => (
  <InputGroupAddon
    align='block-end'
    className={cn('justify-between gap-1', className)}
    {...props}
  />
)

export type PromptInputToolsProps = HTMLAttributes<HTMLDivElement>

export const PromptInputTools = ({
  className,
  ...props
}: PromptInputToolsProps) => (
  <div className={cn('flex items-center gap-1', className)} {...props} />
)

export type PromptInputButtonProps = ComponentProps<typeof InputGroupButton>

export const PromptInputButton = ({
  variant = 'ghost',
  className,
  size,
  ...props
}: PromptInputButtonProps) => {
  const newSize =
    size ?? (Children.count(props.children) > 1 ? 'sm' : 'icon-sm')

  return (
    <InputGroupButton
      className={cn(className)}
      size={newSize}
      type='button'
      variant={variant}
      {...props}
    />
  )
}

export type PromptInputActionMenuProps = ComponentProps<typeof DropdownMenu>
export const PromptInputActionMenu = (props: PromptInputActionMenuProps) => (
  <DropdownMenu {...props} />
)

export type PromptInputActionMenuTriggerProps = PromptInputButtonProps

export const PromptInputActionMenuTrigger = ({
  className,
  children,
  ...props
}: PromptInputActionMenuTriggerProps) => (
  <DropdownMenuTrigger
    render={<PromptInputButton className={className} {...props} />}
  >
    {children ?? <PlusIcon className='size-4' />}
  </DropdownMenuTrigger>
)

export type PromptInputActionMenuContentProps = ComponentProps<
  typeof DropdownMenuContent
>
export const PromptInputActionMenuContent = ({
  className,
  ...props
}: PromptInputActionMenuContentProps) => (
  <DropdownMenuContent align='start' className={cn(className)} {...props} />
)

export type PromptInputActionMenuItemProps = ComponentProps<
  typeof DropdownMenuItem
>
export const PromptInputActionMenuItem = ({
  className,
  ...props
}: PromptInputActionMenuItemProps) => (
  <DropdownMenuItem className={cn(className)} {...props} />
)

// Note: Actions that perform side-effects (like opening a file dialog)
// are provided in opt-in modules (e.g., prompt-input-attachments).

export type PromptInputSubmitProps = ComponentProps<typeof InputGroupButton> & {
  status?: ChatStatus
}

export const PromptInputSubmit = ({
  className,
  variant = 'default',
  size = 'icon-sm',
  status,
  children,
  ...props
}: PromptInputSubmitProps) => {
  const { t } = useTranslation()
  let Icon = <SendIcon className='size-4' />

  if (status === 'submitted') {
    Icon = <Loader2Icon className='size-4 animate-spin' />
  } else if (status === 'streaming') {
    Icon = <SquareIcon className='size-4' />
  } else if (status === 'error') {
    Icon = <XIcon className='size-4' />
  }

  return (
    <InputGroupButton
      aria-label={t('Submit')}
      className={cn(className)}
      size={size}
      type='submit'
      variant={variant}
      {...props}
    >
      {children ?? Icon}
    </InputGroupButton>
  )
}

interface SpeechRecognition extends EventTarget {
  continuous: boolean
  interimResults: boolean
  lang: string
  start(): void
  stop(): void
  onstart: ((this: SpeechRecognition, ev: Event) => void) | null
  onend: ((this: SpeechRecognition, ev: Event) => void) | null
  onresult:
    | ((this: SpeechRecognition, ev: SpeechRecognitionEvent) => void)
    | null
  onerror:
    | ((this: SpeechRecognition, ev: SpeechRecognitionErrorEvent) => void)
    | null
}

interface SpeechRecognitionEvent extends Event {
  results: SpeechRecognitionResultList
}

type SpeechRecognitionResultList = {
  readonly length: number
  item(index: number): SpeechRecognitionResult
  [index: number]: SpeechRecognitionResult
}

type SpeechRecognitionResult = {
  readonly length: number
  item(index: number): SpeechRecognitionAlternative
  [index: number]: SpeechRecognitionAlternative
  isFinal: boolean
}

type SpeechRecognitionAlternative = {
  transcript: string
  confidence: number
}

interface SpeechRecognitionErrorEvent extends Event {
  error: string
}

declare global {
  interface Window {
    SpeechRecognition: {
      new (): SpeechRecognition
    }
    webkitSpeechRecognition: {
      new (): SpeechRecognition
    }
  }
}

export type PromptInputSpeechButtonProps = ComponentProps<
  typeof PromptInputButton
> & {
  textareaRef?: RefObject<HTMLTextAreaElement | null>
  onTranscriptionChange?: (text: string) => void
}

export const PromptInputSpeechButton = ({
  className,
  textareaRef,
  onTranscriptionChange,
  ...props
}: PromptInputSpeechButtonProps) => {
  const [isListening, setIsListening] = useState(false)
  const [recognition, setRecognition] = useState<SpeechRecognition | null>(null)
  const recognitionRef = useRef<SpeechRecognition | null>(null)

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
    ) {
      const SpeechRecognition =
        window.SpeechRecognition || window.webkitSpeechRecognition
      const speechRecognition = new SpeechRecognition()

      speechRecognition.continuous = true
      speechRecognition.interimResults = true
      speechRecognition.lang = 'en-US'

      speechRecognition.onstart = () => {
        setIsListening(true)
      }

      speechRecognition.onend = () => {
        setIsListening(false)
      }

      speechRecognition.onresult = (event) => {
        let finalTranscript = ''

        // eslint-disable-next-line unicorn/prefer-spread
        const results = Array.from(event.results)

        for (const result of results) {
          if (result.isFinal) {
            finalTranscript += result[0]?.transcript ?? ''
          }
        }

        if (finalTranscript && textareaRef?.current) {
          const textarea = textareaRef.current
          const currentValue = textarea.value
          const newValue =
            currentValue + (currentValue ? ' ' : '') + finalTranscript

          textarea.value = newValue
          textarea.dispatchEvent(new Event('input', { bubbles: true }))
          onTranscriptionChange?.(newValue)
        }
      }

      speechRecognition.onerror = (event) => {
        // eslint-disable-next-line no-console
        console.error('Speech recognition error:', event.error)
        setIsListening(false)
      }

      recognitionRef.current = speechRecognition
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setRecognition(speechRecognition)
    }

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop()
      }
    }
  }, [textareaRef, onTranscriptionChange])

  const toggleListening = useCallback(() => {
    if (!recognition) {
      return
    }

    if (isListening) {
      recognition.stop()
    } else {
      recognition.start()
    }
  }, [recognition, isListening])

  return (
    <PromptInputButton
      className={cn(
        'relative transition-all duration-200',
        isListening && 'bg-accent text-accent-foreground animate-pulse',
        className
      )}
      disabled={!recognition}
      onClick={toggleListening}
      {...props}
    >
      <MicIcon className='size-4' />
    </PromptInputButton>
  )
}

export type PromptInputModelSelectProps = ComponentProps<typeof Select>

export const PromptInputModelSelect = (props: PromptInputModelSelectProps) => (
  <Select {...props} />
)

export type PromptInputModelSelectTriggerProps = ComponentProps<
  typeof SelectTrigger
>

export const PromptInputModelSelectTrigger = ({
  className,
  size = 'sm',
  ...props
}: PromptInputModelSelectTriggerProps) => (
  <SelectTrigger
    className={cn(
      'text-muted-foreground border-none bg-transparent font-medium shadow-none transition-colors',
      'hover:bg-accent hover:text-foreground [&[aria-expanded="true"]]:bg-accent [&[aria-expanded="true"]]:text-foreground',
      className
    )}
    size={size}
    {...props}
  />
)

export type PromptInputModelSelectContentProps = ComponentProps<
  typeof SelectContent
>

export const PromptInputModelSelectContent = ({
  className,
  ...props
}: PromptInputModelSelectContentProps) => (
  <SelectContent className={cn(className)} {...props} />
)

export type PromptInputModelSelectItemProps = ComponentProps<typeof SelectItem>

export const PromptInputModelSelectItem = ({
  className,
  ...props
}: PromptInputModelSelectItemProps) => (
  <SelectItem className={cn(className)} {...props} />
)

export type PromptInputModelSelectValueProps = ComponentProps<
  typeof SelectValue
>

export const PromptInputModelSelectValue = ({
  className,
  ...props
}: PromptInputModelSelectValueProps) => (
  <SelectValue className={cn(className)} {...props} />
)

export type PromptInputHoverCardProps = ComponentProps<typeof HoverCard>

export const PromptInputHoverCard = (props: PromptInputHoverCardProps) => (
  <HoverCard {...props} />
)

export type PromptInputHoverCardTriggerProps = ComponentProps<
  typeof HoverCardTrigger
>

export const PromptInputHoverCardTrigger = ({
  delay = 0,
  closeDelay = 0,
  ...props
}: PromptInputHoverCardTriggerProps) => (
  <HoverCardTrigger delay={delay} closeDelay={closeDelay} {...props} />
)

export type PromptInputHoverCardContentProps = ComponentProps<
  typeof HoverCardContent
>

export const PromptInputHoverCardContent = ({
  align = 'start',
  ...props
}: PromptInputHoverCardContentProps) => (
  <HoverCardContent align={align} {...props} />
)

export type PromptInputTabsListProps = HTMLAttributes<HTMLDivElement>

export const PromptInputTabsList = ({
  className,
  ...props
}: PromptInputTabsListProps) => <div className={cn(className)} {...props} />

export type PromptInputTabProps = HTMLAttributes<HTMLDivElement>

export const PromptInputTab = ({
  className,
  ...props
}: PromptInputTabProps) => <div className={cn(className)} {...props} />

export type PromptInputTabLabelProps = HTMLAttributes<HTMLHeadingElement>

export const PromptInputTabLabel = ({
  className,
  ...props
}: PromptInputTabLabelProps) => (
  <h3
    className={cn(
      'text-muted-foreground mb-2 px-3 text-xs font-medium',
      className
    )}
    {...props}
  />
)

export type PromptInputTabBodyProps = HTMLAttributes<HTMLDivElement>

export const PromptInputTabBody = ({
  className,
  ...props
}: PromptInputTabBodyProps) => (
  <div className={cn('space-y-1', className)} {...props} />
)

export type PromptInputTabItemProps = HTMLAttributes<HTMLDivElement>

export const PromptInputTabItem = ({
  className,
  ...props
}: PromptInputTabItemProps) => (
  <div
    className={cn(
      'hover:bg-accent flex items-center gap-2 px-3 py-2 text-xs',
      className
    )}
    {...props}
  />
)

export type PromptInputCommandProps = ComponentProps<typeof Command>

export const PromptInputCommand = ({
  className,
  ...props
}: PromptInputCommandProps) => <Command className={cn(className)} {...props} />

export type PromptInputCommandInputProps = ComponentProps<typeof CommandInput>

export const PromptInputCommandInput = ({
  className,
  ...props
}: PromptInputCommandInputProps) => (
  <CommandInput className={cn(className)} {...props} />
)

export type PromptInputCommandListProps = ComponentProps<typeof CommandList>

export const PromptInputCommandList = ({
  className,
  ...props
}: PromptInputCommandListProps) => (
  <CommandList className={cn(className)} {...props} />
)

export type PromptInputCommandEmptyProps = ComponentProps<typeof CommandEmpty>

export const PromptInputCommandEmpty = ({
  className,
  ...props
}: PromptInputCommandEmptyProps) => (
  <CommandEmpty className={cn(className)} {...props} />
)

export type PromptInputCommandGroupProps = ComponentProps<typeof CommandGroup>

export const PromptInputCommandGroup = ({
  className,
  ...props
}: PromptInputCommandGroupProps) => (
  <CommandGroup className={cn(className)} {...props} />
)

export type PromptInputCommandItemProps = ComponentProps<typeof CommandItem>

export const PromptInputCommandItem = ({
  className,
  ...props
}: PromptInputCommandItemProps) => (
  <CommandItem className={cn(className)} {...props} />
)

export type PromptInputCommandSeparatorProps = ComponentProps<
  typeof CommandSeparator
>

export const PromptInputCommandSeparator = ({
  className,
  ...props
}: PromptInputCommandSeparatorProps) => (
  <CommandSeparator className={cn(className)} {...props} />
)
