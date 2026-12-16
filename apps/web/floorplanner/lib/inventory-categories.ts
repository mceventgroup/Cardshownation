import type { Vendor } from '../domain/types'

/** Stable booth categories. These keys (not the private raw inventory) may be published. */
export const CATEGORY_STYLES = {
  sports: { label: 'Sports', color: '#1d4ed8' },
  pokemon: { label: 'Pokémon', color: '#b91c1c' },
  tcg: { label: 'Other TCG', color: '#15803d' },
  nonsport: { label: 'Non-sport', color: '#7e22ce' },
  supplies: { label: 'Supplies', color: '#a16207' },
  other: { label: 'Other', color: '#475569' },
  mixed: { label: 'Mixed', color: '#0f766e' },
  unknown: { label: 'Not listed', color: '#94a3b8' },
  open: { label: 'Open tables', color: '#f8fafc' },
  held: { label: 'Reserved', color: '#c4b5fd' },
} as const
export type CategoryColorKey = keyof typeof CATEGORY_STYLES
export type InventoryCategory = Exclude<CategoryColorKey, 'mixed' | 'unknown' | 'open' | 'held'>
export const INVENTORY_CATEGORIES: InventoryCategory[] = ['sports', 'pokemon', 'tcg', 'nonsport', 'supplies', 'other']
export const CATEGORY_MAP_KEY = 'category:all'
export const categoryKey = (category: CategoryColorKey) => 'category:' + category
export const isCategoryView = (key: string | null | undefined) => Boolean(key?.startsWith('category:'))
export function selectedCategory(key: string | null | undefined): CategoryColorKey | null {
  const category = key?.slice('category:'.length)
  return isCategoryView(key) && category && Object.hasOwn(CATEGORY_STYLES, category) ? category as CategoryColorKey : null
}

export function classifyInventory(value: string): InventoryCategory[] {
  const text = value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  if (!text.trim() || /^(?:n\/?a|none|unknown|not listed|standard|premium|regular|vendor|table|-+)$/i.test(text.trim())) return []
  const groups = new Set<InventoryCategory>()
  for (const part of text.replace(/\bflesh\s*&\s*blood\b/g, 'flesh and blood').split(/[,\n/|;&+]+/)) {
    const pokemon = /\bpok[eé]mon\b/.test(part)
    const nonsport = /\bnon[\s-]*sports?\b|\b(?:disney|marvel|star wars|wwe entertainment|garbage pail kids|comic(?:s)?|entertainment cards?)\b/.test(part)
    const tcg = /\b(?:magic(?: the gathering)?|mtg|yu[\s-]*gi[\s-]*oh|one piece|lorcana|flesh and blood|star wars unlimited|digimon|dragon ball|gundam|hololive|weiss schwarz|riftbound|cardfight|vanguard)\b/.test(part)
      || (!pokemon && /\b(?:tcg|ccg|trading card game)s?\b/.test(part))
    if (pokemon) groups.add('pokemon')
    if (tcg) groups.add('tcg')
    // Disney Lorcana and Star Wars Unlimited are TCGs, not non-sport by themselves.
    if (nonsport && (!tcg || /\bnon[\s-]*sports?\b/.test(part))) groups.add('nonsport')
    if (/\b(?:sports?|baseball|basketball|football|hockey|soccer|racing|golf|ufc|wrestling|wwe)\b/.test(part.replace(/\bnon[\s-]*sports?\b/g, ''))) groups.add('sports')
    if (/\b(?:supplies|sleeves|top[\s-]*loaders?|binders?|display cases?|card stands?|storage boxes?)\b/.test(part)) groups.add('supplies')
  }
  // "Other" is a catchall; don't turn a clearly categorized booking into Mixed.
  return INVENTORY_CATEGORIES.filter(category => groups.has(category) || (!groups.size && category === 'other'))
}
export function vendorCategories(vendor?: Pick<Vendor, 'inventory' | 'category'> | null): InventoryCategory[] {
  return classifyInventory(vendor?.inventory?.trim() || vendor?.category?.trim() || '')
}
export function colorCategory(categories: readonly InventoryCategory[]): CategoryColorKey {
  return categories.length > 1 ? 'mixed' : categories[0] || 'unknown'
}
export function matchesCategory(categories: readonly InventoryCategory[], key: string | null | undefined): boolean {
  if (!isCategoryView(key) || key === CATEGORY_MAP_KEY) return true
  const category = selectedCategory(key)
  return category === 'mixed' || category === 'unknown'
    ? colorCategory(categories) === category
    : INVENTORY_CATEGORIES.some(c => c === category && categories.includes(c))
}
export type CategoryMapTable = { categories?: readonly InventoryCategory[]; assigned: boolean; held?: boolean }
export function mapTableCategory(table: CategoryMapTable): CategoryColorKey {
  return table.held ? 'held' : table.assigned ? colorCategory(table.categories ?? []) : 'open'
}
export function categoryMapFill(table: CategoryMapTable, key: string): string {
  const color = mapTableCategory(table)
  if (color === 'held' || color === 'open' || key === CATEGORY_MAP_KEY) return CATEGORY_STYLES[color].color
  const category = selectedCategory(key)
  return category && matchesCategory(table.categories ?? [], key) ? CATEGORY_STYLES[category].color : '#e2e8f0'
}
export function categoryLegend(tables: readonly CategoryMapTable[], key: string) {
  if (key === CATEGORY_MAP_KEY) {
    const counts = new Map<CategoryColorKey, number>()
    for (const table of tables) {
      const category = mapTableCategory(table)
      counts.set(category, (counts.get(category) ?? 0) + 1)
    }
    return (Object.keys(CATEGORY_STYLES) as CategoryColorKey[]).filter(c => counts.has(c))
      .map(c => ({ ...CATEGORY_STYLES[c], count: counts.get(c)! }))
  }
  const category = selectedCategory(key)
  if (!category) return []
  const assigned = tables.filter(t => t.assigned && !t.held)
  const count = assigned.filter(t => matchesCategory(t.categories ?? [], key)).length
  return [
    { ...CATEGORY_STYLES[category], count },
    { label: 'Other vendors', color: '#e2e8f0', count: assigned.length - count },
    { ...CATEGORY_STYLES.open, count: tables.filter(t => !t.assigned && !t.held).length },
    { ...CATEGORY_STYLES.held, count: tables.filter(t => t.held).length },
  ].filter(item => item.count > 0 || item.label === CATEGORY_STYLES[category].label)
}
export function categoryChoices(tables: readonly CategoryMapTable[]) {
  return ([...INVENTORY_CATEGORIES, 'mixed', 'unknown'] as CategoryColorKey[]).map(category => ({
    key: categoryKey(category), ...CATEGORY_STYLES[category],
    count: tables.filter(t => t.assigned && !t.held && matchesCategory(t.categories ?? [], categoryKey(category))).length,
  }))
}
