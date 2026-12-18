// Every family on Google Fonts, most popular first. The list is kept here; a font itself is fetched when it is first used.

import list from './google-fonts.json' with { type: 'json' }

/** `from`: a style of one of Google's variable fonts, fetched as that family with some of its axes set, such as filled icons
 *  or Doto's round dots. Material Symbols draw a word such as "favorite" as its icon. */
export interface GoogleFont { family: string; category: string; weights: number[]; big: boolean; from?: { family: string; axes: Record<string, number> } }
const styles = (family: string, category: string, weights: number[], kinds: Record<string, Record<string, number>>): GoogleFont[] =>
  Object.entries(kinds).map(([name, axes]) => ({ family: `${family}${name ? ' ' + name : ''}`, category, weights, big: false, from: { family, axes } }))
/** Google's list leaves the icon fonts out, and gives each variable font only as it is by default. */
const STYLES: GoogleFont[] = [
  ...['Rounded', 'Outlined', 'Sharp'].flatMap(style => styles(`Material Symbols ${style}`, 'Icons', [200, 300, 400, 500, 700], { '': { opsz: 24, FILL: 0, GRAD: 0 }, Filled: { opsz: 24, FILL: 1, GRAD: 0 } })),
  ...styles('Doto', 'Display', [100, 200, 300, 400, 500, 600, 700, 800, 900], { Rounded: { ROND: 100 } }),
]
export const GOOGLE: GoogleFont[] = [...(list as [string, string, string, number][]).map(([family, category, weights, big]) => ({ family, category, weights: weights.split(' ').map(Number), big: !!big })), ...STYLES.filter(f => !(list as string[][]).some(([name]) => name === f.family))]
export const google = new Map(GOOGLE.map(f => [f.family, f]))
export const CATEGORIES = ['Sans Serif', 'Serif', 'Display', 'Handwriting', 'Monospace', 'Icons']
export const isIconFont = (family: string) => google.get(family)?.category === 'Icons'
/** Google's css2 query for some weights of a family: its axes in the order Google wants, lower case first. */
export function googleQuery(f: GoogleFont, weights: number[]): string {
  if (!f.from) return `${encodeURIComponent(f.family)}:wght@${weights.join(';')}`
  const axes = { ...f.from.axes, wght: 0 }, tags = Object.keys(axes).sort((a, b) => (a === a.toLowerCase() ? 0 : 1) - (b === b.toLowerCase() ? 0 : 1) || (a < b ? -1 : 1))
  return `${encodeURIComponent(f.from.family)}:${tags.join(',')}@${weights.map(w => tags.map(t => t === 'wght' ? w : f.from!.axes[t]).join(',')).join(';')}`
}

/** Names that start with the words first; among equals, the popular first. */
export function findFonts<T extends { family: string }>(fonts: T[], query: string): T[] {
  const q = query.trim().toLowerCase()
  if (!q) return fonts
  const found = fonts.filter(f => f.family.toLowerCase().includes(q)), starts = (f: T) => f.family.toLowerCase().startsWith(q)
  return [...found.filter(starts), ...found.filter(f => !starts(f))]
}
export const nearest = (weights: number[], to: number) => weights.reduce((a, b) => Math.abs(b - to) < Math.abs(a - to) ? b : a)
