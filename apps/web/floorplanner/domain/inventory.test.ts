import assert from 'node:assert/strict'
import test from 'node:test'
import {matches,parseDetails,showDates,showDay,vendorBadges,isVerdict} from './inventory'

test('show windows use Central time, valid calendar dates and at most seven days',()=>{
  assert.equal(showDay(new Date('2026-12-20T05:59:59Z')),'2026-12-19')
  assert.equal(showDay(new Date('2026-07-20T05:00:00Z')),'2026-07-20')
  assert.ok(showDates('2026-12-19','2026-12-25'))
  assert.equal(showDates('2026-12-19','2026-12-26'),null)
  assert.equal(showDates('2026-12-19','2026-12-18'),null)
  assert.equal(showDates('2026-02-29','2026-03-01'),null)
})

test('search handles accents and separates for-sale details from wants',()=>{
  const details=parseDetails({games:'Pokémon, One Piece',sets:'151',pokemon:'Gengar',wants:'Royals',notes:'private'})!
  assert.equal(matches(details,'pokemon 151 GENGAR',false),true)
  assert.equal(matches(details,'Royals',false),false)
  assert.equal(matches(details,'royals',true),true)
  assert.equal(matches(details,'151',true),false)
  assert.equal('notes' in details,false)
})

test('a listing needs stock and rejects contact details and invalid values',()=>{
  for(const item of [{wants:'buying'}, {sets:' '}, {players:3}, {cards:'a'.repeat(601)},
    {games:'Cards',wants:'me@example.org'}, {players:'(316) 555-1234'}, {sets:'https://example.org'}])
    assert.equal(parseDetails(item),null)
  assert.equal(isVerdict('constructor'),false)
})

test('sold out earns progress without lowering vendor accuracy or counting toward five ratings',()=>{
  const dates={start:'2026-12-19',end:'2026-12-20'}
  const details=parseDetails({cards:'Royals rookies'})!
  const badges=(yes:number,partial:number,no:number)=>vendorBadges(details,dates.start,dates.start,dates,{yes,no,partial,sold:100})
  assert.deepEqual(badges(4,0,1),['Show Ready','Card Spotlight','Confirmed Today','Collector Confirmed'])
  assert.equal(badges(4,0,0).includes('Collector Confirmed'),false)
  assert.equal(badges(3,2,0).includes('Collector Confirmed'),false)
})
