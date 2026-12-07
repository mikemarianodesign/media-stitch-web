// Ideas from an agent, side by side, for the person to choose from.

import { $, button, el } from './ui.ts'

export interface Idea { name: string; about: string; picture: string }
/** One that was chosen, or what they said instead, or neither: they closed it. */
export interface Answer { chosen?: string; instead?: string }

let dismiss: (() => void) | null = null

export function chooseIdea(ideas: Idea[], best?: string): Promise<Answer> {
  // Newer ideas take the place of older ones.
  dismiss?.()
  return new Promise(resolve => {
    const d = el('dialog', { className: 'ideas', ariaLabel: 'Choose an idea' })
    let answer: Answer = {}
    const done = (a: Answer) => { answer = a; d.close() }
    const say = el('textarea', { rows: 1, placeholder: 'None of these? Say what you\'d like instead', ariaLabel: 'What you\'d like instead' })
    const others = button('Show me others', '', () => done({ instead: say.value.trim() }))
    d.append(
      el('header', {}, el('h2', { textContent: 'Which one should be made?' }), button('Decide later', '', () => d.close())),
      el('div', { className: 'choices' }, ...ideas.map(i => {
        const pick = el('button', { type: 'button', className: 'primary', textContent: 'Make this one', ariaLabel: `Make ${i.name}`, onclick: () => done({ chosen: i.name }) })
        return el('article', {}, el('img', { src: `data:image/jpeg;base64,${i.picture}`, alt: '' }), el('h3', {}, i.name, ...(i.name === best ? [el('small', { textContent: 'Agent\'s pick' })] : [])), el('p', { textContent: i.about }), pick)
      })),
      el('footer', {}, say, others))
    d.style.setProperty('--ideas', String(ideas.length))
    // Escape or Decide later: the agent is told it is still open.
    d.onclose = () => { if (d.contains($('toast'))) $('stage').append($('toast')); dismiss = null; d.remove(); resolve(answer) }
    dismiss = () => d.close()
    say.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); others.click() } }
    document.body.append(d)
    d.showModal()
    d.querySelector<HTMLElement>('.primary')?.focus()
  })
}
