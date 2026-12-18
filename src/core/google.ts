// Every family on Google Fonts, most popular first. The list is kept here; a font itself is fetched when it is first used.

import list from './google-fonts.json' with { type: 'json' }

/** `icons`: Material Symbols, where a word such as "favorite" is drawn as its icon. It is fetched as `icons.family`, filled or not. */
export interface GoogleFont { family: string; category: string; weights: number[]; big: boolean; icons?: { family: string; fill: 0 | 1 } }
/** Icon fonts: Google's list leaves them out, and each comes twice, outlined and filled. */
const ICONS: GoogleFont[] = ['Rounded', 'Outlined', 'Sharp'].flatMap(style => ([0, 1] as const).map(fill => ({
  family: `Material Symbols ${style}${fill ? ' Filled' : ''}`, category: 'Icons', weights: [200, 300, 400, 500, 700], big: false, icons: { family: `Material Symbols ${style}`, fill },
})))
export const GOOGLE: GoogleFont[] = [...(list as [string, string, string, number][]).map(([family, category, weights, big]) => ({ family, category, weights: weights.split(' ').map(Number), big: !!big })), ...ICONS]
export const google = new Map(GOOGLE.map(f => [f.family, f]))
export const CATEGORIES = ['Sans Serif', 'Serif', 'Display', 'Handwriting', 'Monospace', 'Icons']
export const isIconFont = (family: string) => !!google.get(family)?.icons

/** Names that start with the words first; among equals, the popular first. */
export function findFonts<T extends { family: string }>(fonts: T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return fonts
  const found = fonts.filter(f => f.family.toLowerCase().includes(q)), starts = (f: T) => f.family.toLowerCase().startsWith(q)
  return [...found.filter(starts), ...found.filter(f => !starts(f))]
}
export const nearest = (weights: number[], to: number) => weights.reduce((a, b) => Math.abs(b - to) < Math.abs(a - to) ? b : a)
