import type { AssistantConfig } from './config'
import { OpenAiCompatibleProvider, type FetchLike } from './openai-compatible'
import type { ChatProvider } from './provider'

export function createProvider(config: AssistantConfig, fetchImpl?: FetchLike): ChatProvider {
  if (config.provider === 'hosted') {
    return new OpenAiCompatibleProvider({
      id: 'hosted',
      baseUrl: config.hostedBaseUrl,
      apiKey: config.hostedApiKey,
      fetchImpl
    })
  }

  return new OpenAiCompatibleProvider({
    id: 'local',
    baseUrl: config.localBaseUrl,
    fetchImpl
  })
}
