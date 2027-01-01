import { govElements, type GovElement } from '../data/elements'

export interface SearchMatch {
  element: GovElement
  reason?: string  // why it matched, when that isn't obvious from the name or holder
}

/** Lower-case, drop accents and apostrophes, and reduce punctuation to single spaces. */
const normalise = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim()

interface IndexEntry {
  element: GovElement
  name: string
  id: string
  holder: string
  role: string
  description: string
  aliases: { text: string; norm: string; label: string }[]
  topics: { text: string; norm: string }[]
  all: string
}

const index: IndexEntry[] = Object.values(govElements).map(element => {
  const terms = (list: string[] = [], label = '') => list.map(text => ({ text, norm: normalise(text), label: label + text }))
  const entry = {
    element,
    name: normalise(element.name),
    id: normalise(element.id),
    holder: normalise(element.currentHolder ?? ''),
    role: normalise(element.role ?? ''),
    description: normalise(element.description),
    aliases: [
      ...terms(element.aliases, 'Also known as '),
      ...terms(element.shortName ? [element.shortName] : [], 'Also known as '),
      ...terms(element.formerNames, 'Successor to '),
    ],
    topics: terms(element.topics),
  }
  const all = [entry.name, entry.id, entry.holder, entry.role, entry.description, ...entry.aliases.map(a => a.norm), ...entry.topics.map(t => t.norm)].join(' ')
  return { ...entry, all }
})

// Breaks ties between equally good matches: the most senior / best-known kinds first
const subtypeRank = ['prime-minister', 'cabinet-minister', 'ministerial', 'non-ministerial', 'agency']
const rankOf = (el: GovElement) => {
  const i = subtypeRank.indexOf(el.subtype)
  return i === -1 ? subtypeRank.length : i
}

/** Every token starts a word in the text, in any order. */
const startsWords = (text: string, tokens: string[]) => {
  const padded = ` ${text}`
  return tokens.every(t => padded.includes(` ${t}`))
}

/** As startsWords, but very short tokens must be whole words ("mod" shouldn't find "modern"). */
const inProse = (text: string, tokens: string[]) => {
  const padded = ` ${text} `
  return tokens.every(t => padded.includes(t.length <= 3 ? ` ${t} ` : ` ${t}`))
}

function excerpt(text: string, token: string): string {
  const MAX = 90
  if (text.length <= MAX) return text
  const at = Math.max(0, text.toLowerCase().search(new RegExp(`\\b${token}`)))
  let start = at > MAX / 2 ? text.indexOf(' ', at - MAX / 2) + 1 : 0
  if (start > at) start = at
  const end = start + MAX >= text.length ? text.length : text.lastIndexOf(' ', start + MAX)
  return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
}

function score(e: IndexEntry, q: string, tokens: string[]): { score: number; reason?: string } | null {
  if (e.name === q) return { score: 100 }
  const exactAlias = e.aliases.find(a => a.norm === q)
  if (exactAlias) return { score: 95, reason: startsWords(e.name, tokens) ? undefined : exactAlias.label }
  if (e.id === q) return { score: 95 }
  const exactTopic = e.topics.find(t => t.norm === q)
  const topic = exactTopic ?? e.topics.find(t => startsWords(t.norm, tokens))
  if (exactTopic) return { score: 88, reason: startsWords(e.name, tokens) ? undefined : `Related to: ${exactTopic.text}` }
  if (e.name.startsWith(q)) return { score: 85 }
  if (startsWords(e.name, tokens)) return { score: 75 }
  if (e.holder && startsWords(e.holder, tokens)) return { score: 70 }
  const alias = e.aliases.find(a => startsWords(a.norm, tokens))
  if (alias) return { score: 65, reason: alias.label }
  if (topic) return { score: 60, reason: `Related to: ${topic.text}` }
  if (e.name.includes(q)) return { score: 55 }
  if (e.role && inProse(e.role, tokens)) return { score: 50, reason: e.element.role }
  if (startsWords(e.id, tokens)) return { score: 40 }
  if (inProse(e.description, tokens)) return { score: 30, reason: excerpt(e.element.description, tokens[0]) }
  // Words spread across different fields, e.g. a person's name plus their department
  if (tokens.length > 1 && inProse(e.all, tokens)) return { score: 20 }
  return null
}

/** Best matches first; with no query, everything in alphabetical order. */
export function searchElements(query: string): SearchMatch[] {
  const q = normalise(query)
  if (!q && query.trim()) return [] // only punctuation
  if (!q) {
    return index.map(({ element }) => ({ element })).sort((a, b) => a.element.name.localeCompare(b.element.name))
  }
  const tokens = q.split(' ')
  return index
    .flatMap(e => {
      const s = score(e, q, tokens)
      return s ? [{ element: e.element, ...s }] : []
    })
    .sort((a, b) =>
      b.score - a.score ||
      rankOf(a.element) - rankOf(b.element) ||
      a.element.name.localeCompare(b.element.name))
    .map(({ element, reason }) => ({ element, reason }))
}
