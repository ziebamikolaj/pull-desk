// The code of the made-up pull requests, each file before and after. The patches are worked out from these.
const LIST = (inner, top = '') => `import type { Ingredient } from './types'
${top}
export function IngredientList ({ items${top ? ', recipeId' : ''} }: { items: Ingredient[]${top ? ', recipeId: string' : ''} }) {
${inner}
}
`
const PAGE = (list, more = '') => `import { IngredientList } from './ingredient-list'
import { Steps } from './steps'
${more ? "import { CookingView } from './cooking-view'\n" : ''}import type { Recipe } from './types'

export function RecipePage ({ recipe }: { recipe: Recipe }) {
  return (
    <main>
      <h1>{recipe.title}</h1>
      <p className="sub">For {recipe.people} people, {recipe.minutes} minutes</p>
      <img src={recipe.photo} alt="" />
      ${list}
      <Steps steps={recipe.steps} />
${more}    </main>
  )
}
`
const PARSE = `export function parseQuantity (text: string): Quantity | null {
  const match = /^([\\d.,/]+)\\s*([a-z]*)/i.exec(text.trim())
  if (!match) return null
  const [, amount, unit] = match
  const value = amount.includes('/')
    ? amount.split('/').map(Number).reduce((a, b) => a / b)
    : Number(amount.replace(',', '.'))
  return Number.isFinite(value) ? { value, unit: unit.toLowerCase() } : null
}
`
const ADD = `export function addQuantities (a: Quantity, b: Quantity): Quantity | null {
  if (a.unit === b.unit) return { value: a.value + b.value, unit: a.unit }
  const [x, y] = [toBase(a), toBase(b)]
  if (!x || !y || x.unit !== y.unit) return null
  return { value: x.value + y.value, unit: x.unit }
}
`
const BASE = `const BASE = { kg: ['g', 1000], g: ['g', 1], l: ['ml', 1000], ml: ['ml', 1], tbsp: ['ml', 15], tsp: ['ml', 5] } as const

function toBase ({ value, unit }: Quantity): Quantity | null {
  const known = BASE[unit as keyof typeof BASE]
  return known ? { value: value * known[1], unit: known[0] } : null
}
`
const LOCK = (v, a, b) => `lockfileVersion: '9.0'

importers:

  .:
    devDependencies:
      vite:
        specifier: ^${v}
        version: ${v}

packages:

  vite@${v}:
    resolution: {integrity: sha512-${a}${b}==}
    engines: {node: '>=22.12.0'}
    hasBin: true
`
const PACKAGE = (v) => `{
  "name": "larder",
  "private": true,
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "test": "vitest"
  },
  "devDependencies": {
    "vite": "^${v}",
    "vitest": "^5.0.4"
  }
}
`

export const changes = {
  214: [
    { path: 'src/recipes/use-ticks.ts', after: `import { useEffect, useState } from 'react'

const key = (recipeId: string) => \`larder:ticks:\${recipeId}\`

/** Which ingredients are ticked. Kept on this device only: the next person who cooks this starts with an empty list. */
export function useTicks (recipeId: string) {
  const [ticked, setTicked] = useState<Set<string>>(() => read(recipeId))

  useEffect(() => localStorage.setItem(key(recipeId), JSON.stringify([...ticked])), [recipeId, ticked])

  const toggle = (id: string) => setTicked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return { ticked, toggle }
}

function read (recipeId: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(key(recipeId)) ?? '[]')) } catch { return new Set() }
}
` },
    { path: 'src/recipes/ingredient-list.tsx', before: LIST(`  return (
    <section>
      <h2>Ingredients</h2>
      <ul>
        {items.map((item) => <li key={item.id}>{item.amount} {item.name}</li>)}
      </ul>
    </section>
  )`), after: LIST(`  const { ticked, toggle } = useTicks(recipeId)
  const ready = items.filter((item) => ticked.has(item.id)).length
  return (
    <section>
      <h2>Ingredients</h2>
      <progress value={ready} max={items.length} aria-label="Ingredients that are ready" />
      <p className="sub">{ready} of {items.length} ready</p>
      <ul className="ticks">
        {items.map((item) => (
          <li key={item.id}>
            <label className={ticked.has(item.id) ? 'done' : ''}>
              <input type="checkbox" checked={ticked.has(item.id)} onChange={() => toggle(item.id)} />
              {item.amount} {item.name}
            </label>
          </li>
        ))}
      </ul>
    </section>
  )`, "import { useTicks } from './use-ticks'\n") },
    { path: 'src/recipes/recipe-page.tsx', before: PAGE('<IngredientList items={recipe.ingredients} />'), after: PAGE('<IngredientList items={recipe.ingredients} recipeId={recipe.id} />', '      <CookingView steps={recipe.steps} />\n') },
    { path: 'src/recipes/cooking-view.tsx', after: `import { useState } from 'react'

/** One step at a time, in type you can read from the other side of the kitchen. */
export function CookingView ({ steps }: { steps: string[] }) {
  const [at, setAt] = useState<number | null>(null)
  if (at === null) return <button onClick={() => setAt(0)}>Start cooking</button>
  return (
    <dialog open>
      <p>Step {at + 1} of {steps.length}</p>
      <h2>{steps[at]}</h2>
      <button onClick={() => setAt(at + 1 < steps.length ? at + 1 : null)}>
        {at + 1 < steps.length ? 'Next step' : 'Done'}
      </button>
    </dialog>
  )
}
` },
    { path: 'src/recipes/ingredient-list.test.tsx', after: `import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test } from 'vitest'
import { IngredientList } from './ingredient-list'

const items = [{ id: 'a', amount: '1', name: 'onion' }, { id: 'b', amount: '2', name: 'carrots' }]

test('ticks survive a reload', async () => {
  const { unmount } = render(<IngredientList items={items} recipeId="soup" />)
  await userEvent.click(screen.getByLabelText('1 onion'))
  unmount()
  render(<IngredientList items={items} recipeId="soup" />)
  expect(screen.getByText('1 of 2 ready')).toBeVisible()
})
` }
  ],
  211: [
    { path: 'src/lists/share-link.ts', before: `import { db } from '../db'

/** The address of a list. Anybody who has it can open the list while sharing is on. */
export function linkOf (listId: string) {
  return \`/l/\${listId}\`
}

export async function setSharing (listId: string, on: boolean) {
  await db.lists.update(listId, { shared: on })
}
`, after: `import { randomBytes } from 'node:crypto'
import { db } from '../db'

/** The address of a list. The secret in it is what gives access, not the id of the list. */
export function linkOf (secret: string) {
  return \`/l/\${secret}\`
}

/** Turning sharing off throws the secret away, so an old link can never work again. */
export async function setSharing (listId: string, on: boolean) {
  const secret = on ? randomBytes(16).toString('base64url') : null
  await db.lists.update(listId, { shareSecret: secret })
  return secret
}
` },
    { path: 'src/lists/permissions.ts', before: `import { db } from '../db'

export async function mayRead (userId: string | null, listId: string) {
  const list = await db.lists.find(listId)
  if (!list) return false
  if (list.shared) return true
  return userId !== null && list.members.includes(userId)
}
`, after: `import { db } from '../db'

export async function mayRead (userId: string | null, listId: string, secret?: string) {
  const list = await db.lists.find(listId)
  if (!list) return false
  if (list.shareSecret && secret === list.shareSecret) return true
  return userId !== null && list.members.includes(userId)
}
` },
    { path: 'src/lists/share-dialog.tsx', before: `import { linkOf, setSharing } from './share-link'

export function ShareDialog ({ list }: { list: { id: string, title: string, shared: boolean } }) {
  return (
    <dialog open>
      <h2>Share “{list.title}”</h2>
      <Switch label="Anyone with the link can open the list" on={list.shared} onChange={(on) => setSharing(list.id, on)} />
      <code>{linkOf(list.id)}</code>
    </dialog>
  )
}
`, after: `import { linkOf, setSharing } from './share-link'

export function ShareDialog ({ list }: { list: { id: string, title: string, shareSecret: string | null } }) {
  return (
    <dialog open>
      <h2>Share “{list.title}”</h2>
      <Switch label="Anyone with the link can open the list" on={list.shareSecret !== null} onChange={(on) => setSharing(list.id, on)} />
      {list.shareSecret
        ? <code>{linkOf(list.shareSecret)}</code>
        : <p className="warn">The old link no longer works. Turning this on makes a new one.</p>}
    </dialog>
  )
}
` },
    { path: 'db/migrations/0031_share_secret.sql', after: `alter table lists add column share_secret text unique;
alter table lists drop column shared;
` }
  ],
  208: [
    { path: 'src/search/rank.ts', after: `import type { Entry } from './search-index'

/** A match in the title beats everything else, then recipes before the pantry, then the shorter title. */
export function rank (query: string, entries: Entry[]) {
  const words = query.toLowerCase().split(/\\s+/)
  const score = (entry: Entry) => {
    const title = entry.title.toLowerCase()
    const inTitle = words.filter((word) => title.includes(word)).length
    return inTitle * 100 + (entry.kind === 'recipe' ? 10 : 0) - title.length / 100
  }
  return [...entries].sort((a, b) => score(b) - score(a))
}
` },
    { path: 'src/search/search-index.ts', before: `import type { Recipe } from '../recipes/types'

export interface Entry { id: string, title: string }

export function indexRecipes (recipes: Recipe[]): Entry[] {
  return recipes.map(({ id, title }) => ({ id, title }))
}
`, after: `import type { PantryItem } from '../pantry/types'
import type { Recipe } from '../recipes/types'

export interface Entry { id: string, title: string, kind: 'recipe' | 'pantry' }

export function buildIndex (recipes: Recipe[], pantry: PantryItem[]): Entry[] {
  return [
    ...recipes.map(({ id, title }) => ({ id, title, kind: 'recipe' as const })),
    ...pantry.map(({ id, name }) => ({ id, title: name, kind: 'pantry' }))
  ]
}
` },
    { path: 'src/pantry/pantry-search.ts', before: `import type { PantryItem } from './types'

export function searchPantry (query: string, items: PantryItem[]) {
  return items.filter((item) => item.name.toLowerCase().includes(query.toLowerCase()))
}
` },
    { path: 'src/search/rank.test.ts', after: `import { expect, test } from 'vitest'
import { rank } from './rank'

const rice = { id: '1', title: 'Lentils with rice', kind: 'recipe' as const }
const lentils = { id: '2', title: 'Lentils', kind: 'pantry' as const }

test('a recipe comes before the pantry item with the same word', () => {
  expect(rank('lentils', [lentils, rice])[0]).toBe(rice)
})

test('an exact title comes first', () => {
  expect(rank('lentils', [rice, lentils])[0]).toBe(lentils)
})
` }
  ],
  215: [
    { path: 'src/plan/planner.tsx', before: `import { addDays, startOfWeek } from '../dates'
import { Week } from './week'
import type { Plan } from './types'

export function Planner ({ plan }: { plan: Plan }) {
  const from = startOfWeek(new Date())
  return (
    <main>
      <h1>Meal plan</h1>
      <Week from={from} to={addDays(from, 6)} meals={plan.meals} />
    </main>
  )
}
`, after: `import { addDays, startOfWeek } from '../dates'
import { Week } from './week'
import type { Plan } from './types'

export function Planner ({ plan }: { plan: Plan }) {
  const from = startOfWeek(new Date())
  const next = addDays(from, 7)
  return (
    <main>
      <h1>Meal plan</h1>
      <h2>This week</h2>
      <Week from={from} to={addDays(from, 6)} meals={plan.meals} />
      <h2>Next week</h2>
      <Week from={next} to={addDays(next, 6)} meals={plan.meals} />
    </main>
  )
}
` },
    { path: 'src/plan/shopping.ts', before: `import type { Meal } from './types'

/** Everything the planned meals need. */
export function shoppingFor (meals: Meal[]) {
  return meals.flatMap((meal) => meal.ingredients)
}
`, after: `import type { Meal } from './types'

/** Everything the meals of the next seven days need. */
export function shoppingFor (meals: Meal[]) {
  const soon = [...meals].sort((a, b) => a.day.localeCompare(b.day))
  return soon.slice(0, 7).flatMap((meal) => meal.ingredients)
}
` },
    { path: 'src/plan/planner.test.tsx', after: `import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { Planner } from './planner'

test('shows two weeks', () => {
  render(<Planner plan={{ meals: [] }} />)
  expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2)
})
` }
  ],
  212: [
    { path: 'src/units/quantity.ts', after: `export interface Quantity { value: number, unit: string }

${PARSE}
${ADD}
${BASE}` },
    { path: 'src/units/format.ts', before: `interface Quantity { value: number, unit: string }

${PARSE}
export function formatQuantity ({ value, unit }: Quantity) {
  const rounded = Math.round(value * 100) / 100
  return unit ? \`\${rounded} \${unit}\` : String(rounded)
}
`, after: `import type { Quantity } from './quantity'

export function formatQuantity ({ value, unit }: Quantity) {
  const rounded = Math.round(value * 100) / 100
  return unit ? \`\${rounded} \${unit}\` : String(rounded)
}
` },
    { path: 'src/lists/shopping-total.ts', before: `import type { Item } from './types'

interface Quantity { value: number, unit: string }

${ADD}
${BASE}
export function total (items: Item[]) {
  return items.map((item) => item.quantity).reduce((a, b) => addQuantities(a, b) ?? a)
}
`, after: `import { addQuantities } from '../units/quantity'
import type { Item } from './types'

export function total (items: Item[]) {
  return items.map((item) => item.quantity).reduce((a, b) => addQuantities(a, b) ?? a)
}
` }
  ],
  206: [
    { path: 'src/import/read-page.ts', after: `import type { Recipe } from '../recipes/types'

const DATA = /<script[^>]+application\\/ld\\+json[^>]*>([\\s\\S]*?)<\\/script>/g

/** Reads the recipe data a page publishes about itself. Returns null when there is none: guessing from the text went wrong too often. */
export function readPage (html: string): Partial<Recipe> | null {
  for (const [, json] of html.matchAll(DATA)) {
    const found = findRecipe(safely(json))
    if (found) return { title: found.name, ingredients: found.recipeIngredient, steps: found.recipeInstructions?.map((s) => s.text) }
  }
  return null
}

function findRecipe (data: unknown): LdRecipe | null {
  const list = Array.isArray(data) ? data : [data]
  return list.find((x) => x?.['@type'] === 'Recipe') ?? null
}

const safely = (json: string) => { try { return JSON.parse(json) } catch { return null } }
` },
    { path: 'src/import/import-route.ts', after: `import { readPage } from './read-page'

export async function importRecipe (address: string) {
  const url = new URL(address)
  if (url.protocol !== 'https:') throw new Error('Only https addresses')
  const page = await fetch(url, { signal: AbortSignal.timeout(5000) })
  return readPage(await page.text())
}
` },
    { path: 'src/recipes/new-recipe.tsx', before: `export function NewRecipe () {
  return <RecipeForm />
}
`, after: `import { ImportField } from '../import/import-field'

export function NewRecipe () {
  return (
    <>
      <ImportField />
      <RecipeForm />
    </>
  )
}
` }
  ],
  217: [
    { path: 'src/units/density.ts', after: `/** What a cup of something weighs, in grams. */
const CUP: Record<string, number> = { flour: 120, sugar: 200, butter: 227, honey: 340, oats: 90, rice: 185 }

export function cupsToGrams (cups: number, ingredient: string) {
  const known = Object.keys(CUP).find((name) => ingredient.toLowerCase().includes(name))
  return known ? cups * CUP[known] : null
}
` },
    { path: 'src/units/convert.ts', before: `export function toMetric (amount: number, unit: string) {
  if (unit === 'cup') return { amount: amount * 236, unit: 'g' }
  if (unit === 'oz') return { amount: amount * 28.35, unit: 'g' }
  return { amount, unit }
}
`, after: `import { cupsToGrams } from './density'

export function toMetric (amount: number, unit: string, ingredient: string) {
  if (unit === 'cup') {
    const grams = cupsToGrams(amount, ingredient)
    return grams === null ? { amount: amount * 236, unit: 'ml' } : { amount: grams, unit: 'g' }
  }
  if (unit === 'oz') return { amount: amount * 28.35, unit: 'g' }
  return { amount, unit }
}
` }
  ],
  218: [
    { path: 'src/offline/queue.ts', after: `/** Changes made without a network, sent in the order they were made. */
export class Queue {
  #waiting: Change[] = []

  add (change: Change) {
    this.#waiting.push(change)
    if (navigator.onLine) void this.send()
  }

  async send () {
    while (this.#waiting.length) {
      await post(this.#waiting[0])
      this.#waiting.shift()
    }
  }
}
` },
    { path: 'src/lists/use-list.ts', before: `export function useList (id: string) {
  return useQuery(['list', id], () => load(id))
}
`, after: `import { Queue } from '../offline/queue'

const queue = new Queue()
addEventListener('online', () => queue.send())

export function useList (id: string) {
  const list = useQuery(['list', id], () => load(id), { keep: 'device' })
  return { ...list, change: (change: Change) => queue.add({ list: id, ...change }) }
}
` }
  ],
  216: [
    { path: 'package.json', before: PACKAGE('8.1.1'), after: PACKAGE('8.1.3') },
    { path: 'pnpm-lock.yaml', before: LOCK('8.1.1', 'Qm9va3NoZWxm', 'c2lsdmVy'), after: LOCK('8.1.3', 'Q29va2luZ3Bv', 'dGF0b2Vz') }
  ],
  213: [{ path: 'src/mail/reset.ts', before: `export async function sendReset (address: string) {
  await mail.send(address, resetText(await newToken(address)))
}
`, after: `export async function sendReset (address: string) {
  if (await sentLately(address)) return
  await mail.send(address, resetText(await newToken(address)))
}
` }],
  210: [{ path: 'src/recipes/sort.ts', after: `import type { Recipe } from './types'

export const byTime = (recipes: Recipe[]) => [...recipes].sort((a, b) => a.minutes - b.minutes)
` }],
  209: [{ path: 'src/plan/drag.ts', before: `element.addEventListener('mousedown', start)
`, after: `element.addEventListener('pointerdown', start)
` }],
  207: [{ path: 'docs/at-home.md', after: `# Larder at home

1. Install Docker.
2. Run \`docker compose up\`.
3. Open http://localhost:3000.
` }]
}

const HOME = '/home/runner/work/larder/larder'
/** Logs of failed checks by job id: the number of the PR, then the place of the check. */
export const logs = {
  2080: ` ✓ src/recipes/ingredient-list.test.tsx (3 tests)
 ✓ src/plan/planner.test.tsx (1 test)

⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯

 FAIL  src/search/rank.test.ts > an exact title comes first
AssertionError: expected { id: '1', title: 'Lentils with rice', …(1) } to be { id: '2', title: 'Lentils', …(1) } // Object.is equality

- Expected
+ Received

 ❯ src/search/rank.test.ts:12:44
     10|
     11| test('an exact title comes first', () => {
     12|   expect(rank('lentils', [rice, lentils])[0]).toBe(lentils)
       |                                            ^
     13| })

⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯⎯[1/1]⎯

 Test Files  1 failed | 11 passed (12)
##[error]Process completed with exit code 1.`,
  2081: `src/search/search-index.ts(9,5): error TS2322: Type '{ id: string; title: string; kind: string; }[]' is not assignable to type 'Entry[]'.

${HOME}/src/search/rank.ts
  6:9  warning  'score' could be declared outside of the function  unicorn/consistent-function-scoping

##[error]Process completed with exit code 2.`
}
