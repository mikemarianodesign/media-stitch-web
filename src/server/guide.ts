import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const TOPICS = {
  reel: 'plan a reel, ad or launch video: gathering assets, the beat grid, the shot list',
  motion: 'layout, backgrounds, type, footage and scene changes, with numbers',
  critique: 'score an export and find the worst three problems',
} as const
export type Topic = keyof typeof TOPICS
export const guide = (t: Topic) => readFile(join(import.meta.dirname, 'guide', `${t}.md`), 'utf8')
