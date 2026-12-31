export const CONTEXT_LIMITS = {
  selectedText: 4000,
  visibleText: 8000,
  chromeValue: 500,
  title: 300,
  url: 2000,
  total: 12000
} as const

export const REDACTED = '[redacted]'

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

export type AssistantContext = {
  page: PageContext | null
  chrome: ChromeContext | null
  preview: string
}

export type ContextRequest = {
  includePage: boolean
  chrome?: ChromeControlSnapshot
}

export type SendAssistantPayload = {
  prompt: string
  attachContext?: boolean
  includePage?: boolean
  chrome?: ChromeControlSnapshot
}
