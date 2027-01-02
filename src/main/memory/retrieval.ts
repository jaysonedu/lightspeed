const STOP = new Set(
  'a an and are as at be been but by can could did do does for from had has have how i in is it its me my of on or our please so tell that the their them there these they this to was we were what when where which who why will with would you your about am any just say said says show give know'.split(' ')
)

function stem(word: string): string {
  if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`
  if (word.length > 5 && word.endsWith('ing')) return word.slice(0, -3)
  if (word.length > 4 && word.endsWith('ed')) return word.slice(0, -2)
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1)
  return word
}

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((word) => word.length > 1 && !STOP.has(word)).map(stem)
}

// Splits text on line and sentence boundaries into chunks of roughly `size` characters.
export function chunkText(text: string, size = 450): string[] {
  const pieces: string[] = []
  for (const raw of text.split(/\n+/)) {
    const line = raw.replace(/\s+/g, ' ').trim()
    if (!line) continue
    if (line.length <= size) {
      pieces.push(line)
      continue
    }
    for (const sentence of line.split(/(?<=[.!?])\s+/)) {
      for (let i = 0; i < sentence.length; i += size) pieces.push(sentence.slice(i, i + size))
    }
  }
  const chunks: string[] = []
  let current = ''
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > size) {
      chunks.push(current)
      current = ''
    }
    current = current ? `${current} ${piece}` : piece
  }
  if (current) chunks.push(current)
  return chunks
}

export type Indexed<T> = { item: T; terms: Map<string, number>; length: number; boost?: number }

export function index<T>(item: T, text: string, boost = 1): Indexed<T> {
  const tokens = tokenize(text)
  const terms = new Map<string, number>()
  for (const token of tokens) terms.set(token, (terms.get(token) ?? 0) + 1)
  return { item, terms, length: tokens.length, boost }
}

// BM25 ranking. Runs in memory with no model or network.
export function rank<T>(query: string, docs: readonly Indexed<T>[]): { item: T; score: number }[] {
  const terms = [...new Set(tokenize(query))]
  if (!terms.length || !docs.length) return []
  const average = docs.reduce((sum, doc) => sum + doc.length, 0) / docs.length || 1
  const idf = new Map(
    terms.map((term) => {
      const hits = docs.filter((doc) => doc.terms.has(term)).length
      return [term, Math.log(1 + (docs.length - hits + 0.5) / (hits + 0.5))]
    })
  )
  const k = 1.2
  const b = 0.75
  return docs
    .map((doc) => {
      let score = 0
      for (const term of terms) {
        const tf = doc.terms.get(term)
        if (tf) score += (idf.get(term) ?? 0) * ((tf * (k + 1)) / (tf + k * (1 - b + (b * doc.length) / average)))
      }
      return { item: doc.item, score: score * (doc.boost ?? 1) }
    })
    .filter((hit) => hit.score > 0)
    .sort((x, y) => y.score - x.score)
}

export type Intent = { current: boolean; past: boolean; activity: boolean; tabs: boolean; selection: boolean }

export function readIntent(question: string): Intent {
  const q = question.toLowerCase()
  const past = /\b(earlier|before|previous(ly)?|prior|ago|last (page|site|website|tab|article)|first (page|site|website)|visited|was (i|reading|looking|on)|were|history|browsed|i (saw|read|opened|looked|searched|downloaded|bookmarked))\b/.test(q)
  const activity = /\b(what (have|did|was) i|been (doing|browsing|looking|reading|up to)|my (session|activity|browsing|history)|browsing|visited|(sites|websites|pages) (did|have|i)|session|summar\w+ my|recap|search(ed)? for|download(ed|s)?|bookmark(ed|s)?)\b/.test(q)
  return {
    past,
    activity,
    tabs: /\btabs?\b/.test(q),
    selection: /\b(select(ed|ion)?|highlight(ed)?|copied)\b/.test(q),
    current: !past && /\b(current(ly)?|right now|this (page|site|website|article|tab|post)|here|where am i|what (site|website|page)|am i (on|looking|reading|viewing))\b/.test(q)
  }
}
