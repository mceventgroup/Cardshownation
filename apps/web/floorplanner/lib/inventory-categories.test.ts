import test from 'node:test'
import assert from 'node:assert/strict'
import { CATEGORY_MAP_KEY, CATEGORY_STYLES, categoryChoices, categoryLegend, categoryMapFill, classifyInventory, matchesCategory, vendorCategories } from './inventory-categories'

test('recognizes broad show categories including distinct non-sport and Pokémon TCG', () => {
  assert.deepEqual(classifyInventory('Graded Pokemon, Raw Pokémon, Other'), ['pokemon'])
  assert.deepEqual(classifyInventory('Sports Memorabilia, Raw Sports Cards, Graded Sports Cards'), ['sports'])
  assert.deepEqual(classifyInventory('Pokémon TCG'), ['pokemon'])
  assert.deepEqual(classifyInventory('Magic the Gathering, One Piece, Yu-Gi-Oh!, Disney Lorcana, Star Wars Unlimited'), ['tcg'])
  assert.deepEqual(classifyInventory('Flesh & Blood'), ['tcg'])
  assert.deepEqual(classifyInventory('Non-Sports, Marvel, Star Wars'), ['nonsport'])
  assert.deepEqual(classifyInventory('Raw Pokemon, Raw Sports Cards, Dragon Ball, Top Loaders'), ['sports','pokemon','tcg','supplies'])
  assert.deepEqual(classifyInventory('Other'), ['other'])
  assert.deepEqual(classifyInventory(''), [])
  assert.deepEqual(vendorCategories({ inventory: '', category: 'Premium' }), [])
  assert.deepEqual(vendorCategories({ inventory: '', category: 'Sports' }), ['sports'])
})
test('mixed vendors are a single color but appear in every relevant spotlight; count tables, not bookings', () => {
  const mixed = { assigned: true, categories: ['sports', 'pokemon'] as const }
  const sports = { assigned: true, categories: ['sports'] as const }
  const blank = { assigned: true, categories: [] }
  const open = { assigned: false, categories: [] }
  const held = { assigned: false, held: true, categories: [] }
  const tables = [mixed, mixed, sports, blank, open, held]
  assert.deepEqual(categoryLegend(tables, CATEGORY_MAP_KEY).map(i=>[i.label,i.count]),
    [['Sports',1],['Mixed',2],['Not listed',1],['Open tables',1],['Reserved',1]])
  assert.equal(categoryChoices(tables).find(i=>i.key==='category:sports')?.count,3)
  assert.equal(categoryChoices(tables).find(i=>i.key==='category:pokemon')?.count,2)
  assert.equal(categoryMapFill(mixed,CATEGORY_MAP_KEY),CATEGORY_STYLES.mixed.color)
  assert.equal(categoryMapFill(mixed,'category:sports'),CATEGORY_STYLES.sports.color)
  assert.equal(categoryMapFill(sports,'category:pokemon'),'#e2e8f0')
  assert.equal(categoryMapFill(held,'category:pokemon'),CATEGORY_STYLES.held.color)
  assert.ok(matchesCategory(mixed.categories,'category:pokemon'))
  assert.ok(matchesCategory(mixed.categories,'category:sports'))
  assert.ok(!matchesCategory(mixed.categories,'category:tcg'))
})
