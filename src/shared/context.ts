export const CONTEXT_LIMITS = {
  selectedText: 4000,
  visibleText: 8000,
  chromeValue: 500,
  title: 300,
  url: 2000,
  total: 12000
} as const

export const REDACTED = '[redacted]'

export const IDE_CONTEXT_LIMITS = {
  client: 80,
  workspace: 200,
  file: 300,
  selection: 4000,
  notes: 1500,
  total: 6000
} as const

export const IDE_CONTEXT_CHANGED = 'The IDE context changed after you reviewed it.'
export const IDE_CONTEXT_GONE = 'The IDE disconnected or cleared its context.'
export const IDE_CONTEXT_UNREVIEWED = 'Review the IDE context before sending it.'

export type PageFieldSnapshot = {
  type: string
  name: string
  value: string
  autocomplete: string
}

export type PageSnapshot = {
  url: string
  title: string
  selectedText: string
  visibleText: string
  fields: PageFieldSnapshot[]
}

export type PageContext = {
  url: string
  title: string
  selectedText: string
  visibleText: string
  empty: boolean
  truncated: boolean
  error: string | null
}

export type ChromeControlSnapshot = {
  id: string
  label: string
  role: string
  type: string
  value: string
  text: string
}

export type ChromeContext = {
  id: string
  label: string
  role: string
  value: string
}

export type IdeContext = {
  client: string
  workspace: string
  file: string
  selection: string
  notes: string
  truncated: boolean
}

export type AssistantContext = {
  page: PageContext | null
  chrome: ChromeContext | null
  ide?: IdeContext
  // Identifies the snapshot the main process holds for this preview.
  reviewId?: string
  preview: string
}

export type ContextRequest = {
  includePage: boolean
  includeIde?: boolean
  chrome?: ChromeControlSnapshot
}

export type SendAssistantPayload = {
  prompt: string
  attachContext?: boolean
  includePage?: boolean
  includeIde?: boolean
  reviewId?: string
  chrome?: ChromeControlSnapshot
}
