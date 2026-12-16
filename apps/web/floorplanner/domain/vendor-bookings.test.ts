import test from 'node:test'
import assert from 'node:assert/strict'
import { useEditorStore } from '../store/index'
import { createAssignmentId } from '../lib/id'
import { vendorReports } from './vendor-converter'
import { autoAssignVendors } from './auto-assign'
import type { TableId, TableObject } from './types'
import { csvImportModule as csv } from './csv-import.impl'

function setup(n = 4, premium = 0) {
  const tables: Record<string, TableObject> = {}
  for (let i = 0; i < n; i++) {
    const id = ('t' + i) as TableId
    tables[id] = {
      id, roomId: 'A', tableNumber: i + 1, displayId: String(i + 1), label: String(i + 1),
      x: i % 10 * 96, y: Math.floor(i / 10) * 120, width: 96, height: 30, premium: i >= n - premium,
      rotation: 0, shape: 'rectangle', rowId: null, sectionId: null, labelOverridden: false, order: i,
    }
  }
  useEditorStore.setState({ ...useEditorStore.getInitialState(), tables })
}
const get = useEditorStore.getState

test('75 vendors, 150 tables, 10 premium at the end • one import and no duplicates on replay', () => {
  setup(150, 10)
  const text = 'Company (Billing),Email,Quantity,Category\n' + Array.from({length:75}, (_,i) =>
    'Vendor ' + i + ',v' + i + '@example.com,2,' + (i < 70 ? 'Standard' : 'Premium')).join('\n')
  get().startImportSession(text)
  assert.equal(get().applyImport(), true)
  const { vendors, tables } = get()
  const result = autoAssignVendors(tables, vendors, {})
  assert.equal(result.assignments.length, 150)
  assert.equal(result.assignments.filter(a => tables[a.tableId].premium && vendors[a.vendorId].premium).length, 10)
  get().startImportSession(text.toUpperCase())
  assert.equal(get().importSession?.conflictSummary.skippedRows, 75)
  assert.equal(get().applyImport(), false)
  assert.equal(Object.values(get().vendors).reduce((n,v) => n + v.tablesNeeded, 0), 150)
  get().undo()
  assert.equal(Object.keys(get().vendors).length, 0)
  get().redo()
  assert.equal(Object.keys(get().vendors).length, 75)
})

test('partial, missing, occupied, duplicated and wrong-tier labels cannot overwrite assignments', () => {
  setup(4,1)
  const head = 'Company,Quantity,Table Number\n'
  get().startImportSession(head + 'First,1,1')
  assert.equal(get().applyImport(), true)
  const original = get().vendorAssignments
  get().startImportSession(head + 'Mixed,2,"9,1"\nRepeat,2,"2,2"\nShort,4,2-3\nTier,1,4\nOccupied,1,1')
  assert.deepEqual(get().importSession?.rows.map(r=>r.conflict?.type),
    ['table-not-found','duplicate-in-import','quantity-mismatch','tier-mismatch','already-assigned'])
  assert.equal(get().applyImport(), false)
  for (let i=0; i<5; i++) get().resolveImportConflict(i,'create-unplaced')
  assert.equal(get().applyImport(), true)
  assert.deepEqual(get().vendorAssignments, original)
  assert.equal(Object.values(get().vendors).find(v=>v.name==='Short')?.tablesNeeded, 4)
  get().undo()
  assert.equal(Object.keys(get().vendors).length, 1)
  assert.deepEqual(get().vendorAssignments, original)
})

test('stale previews are rejected as a whole, and no-email replays and repeated emails are skipped', () => {
  setup()
  get().startImportSession('Company,Quantity,Table Number\nAlpha,1,1\nBeta,2,')
  useEditorStore.setState({tables:{...get().tables,t0:{...get().tables.t0,premium:true}}})
  assert.equal(get().applyImport(), false)
  assert.equal(Object.keys(get().vendors).length,0)
  get().startImportSession('Company,Email,Quantity\nAlpha,,1\n alpha ,,1\nBravo,b@example.com,1\nC,B@example.com,2')
  assert.equal(get().importSession?.conflictSummary.skippedRows,2)
  assert.equal(get().applyImport(),true)
  get().startImportSession('Company,Quantity\nAlpha,1\nBravo,2\nNew,1')
  assert.equal(get().applyImport(),true)
  assert.equal(Object.keys(get().vendors).length,3)
})

test('auto placement refuses spillover, distant tables and split rooms, even when no tables are available', () => {
  setup(4,1)
  get().startImportSession('Company,Quantity,Category\nFirst,2,Standard\nSecond,2,Premium')
  get().applyImport()
  const {tables,vendors} = get()
  const result = autoAssignVendors({...tables, t1:{...tables.t1, roomId:'B'}}, vendors,{})
  assert.equal(result.assignments.length,0)
  assert.equal(result.unassignedVendors.length,2)
  assert.equal(autoAssignVendors({}, vendors,{}).unassignedVendors.length,2)
})

test('CSV parsing handles real quoting, prevents truncation, and refuses partial numbers', () => {
  setup()
  const parsed = csv.parseCSV('Company;Quantity;Notes\r\n"A; B";2;"line one\r\nline two"')
  assert.equal(parsed.rows[0].Company,'A; B')
  assert.equal(parsed.rowCount,1)
  assert.ok(csv.parseCSV('A,A\n1,2').parseErrors.length)
  assert.ok(csv.parseCSV('A,B\n'+'1,2\n'.repeat(5001)).parseErrors.length)
  get().startImportSession('Company,Quantity\nA,2.5\nB,1a\n=Formula,2')
  assert.equal(get().importSession?.conflictSummary.conflictRows,3)
})

test('manual replacements need approval, identify both vendors, and undo restores the original table', () => {
  setup()
  get().startImportSession('Company,Quantity,Table Number,Email,Notes\nOriginal,1,1,o@example.com,Private\nReplacement,1,,r@example.com,Staff only')
  assert.ok(get().applyImport())
  const { vendors, tables, vendorAssignments } = get()
  const original = Object.values(vendorAssignments)[0]
  const other = Object.values(vendors).find(v => v.id !== original.vendorId)!
  const reports = vendorReports(tables, vendors, vendorAssignments)
  assert.equal(reports.staff.length, 3)
  assert.deepEqual(reports.directory, [['Public name','Table Number'],['Original','1']])
  const command = {
    type: 'ASSIGN_VENDOR' as const, prevAssignment: original, timestamp: Date.now(),
    assignment: {...original, id:createAssignmentId(), vendorName:other.name, vendorId:other.id},
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis,'window')
  let accepted = false
  let message = ''
  Object.defineProperty(globalThis,'window',{configurable:true,value:{confirm(text:string){message=text; return accepted}}})
  try {
    assert.equal(get().dispatch(command),false)
    assert.match(message,/Original.*Replacement/)
    assert.deepEqual(get().vendorAssignments,vendorAssignments)
    accepted = true
    assert.equal(get().dispatch(command),true)
    assert.equal(get().dispatch(command),false)
    assert.equal(Object.values(get().vendorAssignments)[0].vendorId,other.id)
    get().undo()
    assert.deepEqual(get().vendorAssignments,vendorAssignments)
  } finally {
    if (previous) Object.defineProperty(globalThis,'window',previous)
    else Reflect.deleteProperty(globalThis,'window')
  }
})

test('tier flags, duplicate companies with changed emails, and malformed lists are safe', () => {
  setup(3,1)
  get().startImportSession('Company,Email,Premium,Quantity,Table Number\nA  Cards,a@example.com,yes,1,3\nA Cards,b@example.com,no,1,1\nOther,,maybe,1,1\nBroken,,no,2,"1,,2"')
  assert.deepEqual(get().importSession!.rows.map(r => r.conflict?.type), [undefined,'duplicate-vendor','invalid-field','quantity-mismatch'])
  get().resolveImportConflict(2,'skip')
  get().resolveImportConflict(3,'skip')
  assert.ok(get().applyImport())
  assert.equal(Object.values(get().vendors)[0].premium, true)
  get().startImportSession('Company,Email,Quantity\na cards,new@example.com,5')
  assert.equal(get().applyImport(), false)
})

test('an occupied table, its tier, and the booking survive rejected edits and roster undo', () => {
  setup()
  get().startImportSession('Company,Quantity,Table Number\nOccupied,1,1')
  assert.ok(get().applyImport())
  const { vendorAssignments, tables, vendors } = get()
  const a = Object.values(vendorAssignments)[0]
  const t = tables[a.tableId]
  assert.equal(get().dispatch({type:'SET_TABLE_PREMIUM', tableIds:[t.id], premium:true, prev:{[t.id]:false}, timestamp:1}), false)
  get().updateVendor(a.vendorId, { premium: true })
  assert.equal(get().vendors[a.vendorId].premium, false)
  assert.equal(get().dispatch({type:'DELETE_TABLES',tables:[t],affectedAssignments:[],timestamp:1}),false)
  assert.equal(get().dispatch({type:'CLEAR_VENDOR_ASSIGNMENT',assignment:a,timestamp:1}),false)
  assert.equal(get().dispatch({type:'ASSIGN_VENDOR',assignment:{...a,id:createAssignmentId(),tableId:tables.t1.id},prevAssignment:null,timestamp:1}),false)
  assert.deepEqual(get().vendorAssignments,vendorAssignments)
  get().clearVendors()
  get().undo()
  assert.deepEqual(get().vendors,vendors)
  assert.deepEqual(get().vendorAssignments,vendorAssignments)
})

test('auto placement extends an existing reservation and separates overlapping room coordinates', () => {
  setup()
  get().startImportSession('Company,Quantity,Table Number\nExisting,1,1\nNext,2,')
  assert.ok(get().applyImport())
  const {vendorAssignments,tables} = get()
  const a = Object.values(vendorAssignments)[0]
  get().updateVendor(a.vendorId,{tablesNeeded:2})
  const result = autoAssignVendors({...tables,t2:{...tables.t2,roomId:'B',x:0},t3:{...tables.t3,roomId:'B',x:96}},get().vendors,vendorAssignments)
  assert.equal(result.assignments.length,3)
  assert.equal(result.assignments.find(b=>b.vendorId === a.vendorId)?.tableId,'t1')
})

test('one mismatch rejects an entire manual batch and approved redo checks again', () => {
  setup(2,1)
  get().startImportSession('Company,Quantity,Table Number\nOriginal,1,1\nNext,2,')
  assert.ok(get().applyImport())
  const {vendors, vendorAssignments, tables} = get()
  const a = Object.values(vendorAssignments)[0]
  const next = Object.values(vendors).find(v=>v.id !== a.vendorId)!
  const created = Object.values(tables).map(t=>({...a,id:createAssignmentId(),tableId:t.id,vendorId:next.id,vendorName:next.name}))
  const batch = {type:'BATCH_ASSIGN_VENDORS' as const,createdAssignments:created,replacedAssignments:[a],timestamp:0}
  const previous = Object.getOwnPropertyDescriptor(globalThis,'window')
  let confirm = false
  const warnings: string[] = []
  Object.defineProperty(globalThis,'window',{configurable:true,value:{confirm(s:string){warnings.push(s);return confirm}}})
  try {
    assert.equal(get().dispatch({...batch,replacedAssignments:[]}),false)
    assert.equal(warnings.length,0)
    assert.equal(get().dispatch(batch),false)
    assert.match(warnings[0],/Original.*Next/)
    assert.match(warnings[0],/Premium table for standard/)
    assert.deepEqual(get().vendorAssignments, vendorAssignments)
    confirm = true
    assert.ok(get().dispatch(batch))
    assert.equal(Object.keys(get().vendorAssignments).length,2)
    get().undo()
    confirm = false
    get().redo()
    assert.deepEqual(get().vendorAssignments, vendorAssignments)
    assert.equal(warnings.length,3)
  } finally {
    if(previous) Object.defineProperty(globalThis,'window',previous)
    else Reflect.deleteProperty(globalThis,'window')
  }
})

test('manual open placements show inline warnings, keep undo, and protect occupied and held tables', () => {
  setup(4, 2)
  get().startImportSession('Company,Quantity,Table Number\nOriginal,1,1\nNext,1,')
  assert.ok(get().applyImport())
  const { vendors, tables, vendorAssignments } = get()
  const a = Object.values(vendorAssignments)[0]
  const vendor = Object.values(vendors).find(v => v.id !== a.vendorId)!
  const place = (tableId: TableId) => get().dispatch({
    type: 'BATCH_ASSIGN_VENDORS', manualPlacement: true, timestamp: 1,
    createdAssignments: [{...a, id: createAssignmentId(), tableId, vendorId: vendor.id, vendorName: vendor.name}],
    replacedAssignments: tableId === a.tableId ? [a] : [],
  })
  assert.equal(place(tables.t2.id), true)
  assert.match(get().placementWarning!, /Premium table for standard/)
  assert.equal(place(tables.t1.id), true)
  assert.match(get().placementWarning!, /2 tables but requested 1/)
  get().undo()
  assert.equal(get().placementWarning, null)
  assert.equal(Object.keys(get().vendorAssignments).length, 2)
  get().redo()
  assert.match(get().placementWarning!, /2 tables but requested 1/)
  assert.equal(place(a.tableId), false)
  assert.deepEqual(get().vendorAssignments[a.id], a)
  get().dispatch({type:'SET_TABLE_HOLD', changes:[{id:tables.t3.id,before:undefined,after:'Staff'}], timestamp:2})
  assert.equal(place(tables.t3.id), false)
})

test('inventory groups include mixed bookings and do not count non-sports cards as sports', async () => {
  const { inventoryGroups } = await import('../lib/show-inventory')
  assert.deepEqual(inventoryGroups('Graded Pokemon, Raw Pokémon, Sports Memorabilia'), ['pokemon', 'sports'])
  assert.deepEqual(inventoryGroups('Raw Sports Cards, Baseball'), ['sports'])
  assert.deepEqual(inventoryGroups('Non-Sports, Non Sport Cards, TCG'), [])
  assert.deepEqual(inventoryGroups(''), [])
})


test('box clear removes only unlocked selected assignments, preserves bookings and tables, and undoes as one batch', () => {
  setup(5)
  get().startImportSession('Company,Quantity,Table Number\nMulti,2,"1,4"\nLocked,1,2\nOther,1,3')
  assert.ok(get().applyImport())
  const locked = Object.values(get().vendors).find(v => v.name === 'Locked')!
  get().updateVendor(locked.id, { locked: true })
  const { tables, vendors, vendorAssignments } = get()
  const initialHistory = get().history.past.length
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let accept = false
  const prompts: string[] = []
  Object.defineProperty(globalThis, 'window', { configurable: true, value: {
    confirm(message: string) { prompts.push(message); return accept },
  } })
  try {
    get().setSelected(['t0'])
    get().setActiveTool('box-select-vendors')
    assert.equal(get().selectedIds.size, 0)
    assert.equal(get().workspaceTab, 'vendors')
    assert.equal(get().workspacePanel, null)
    assert.equal(get().clearSelectedVendorAssignments(), false)
    get().setSelected(['t0', 't1', 't2', 't4'])
    assert.equal(get().clearSelectedVendorAssignments(), false)
    assert.equal(prompts.length, 1)
    assert.match(prompts[0], /2 selected tables/)
    assert.deepEqual(get().vendorAssignments, vendorAssignments)
    accept = true
    assert.equal(get().clearSelectedVendorAssignments(), true)
    assert.equal(prompts.length, 2)
    assert.equal(get().history.past.length, initialHistory + 1)
    assert.deepEqual(Object.values(get().vendorAssignments).map(a => a.tableId).sort(), ['t1', 't3'])
    assert.deepEqual(get().tables, tables)
    assert.deepEqual(get().vendors, vendors)
    assert.equal(get().selectedIds.size, 0)
    get().undo()
    assert.deepEqual(get().vendorAssignments, vendorAssignments)
    get().redo()
    assert.deepEqual(Object.values(get().vendorAssignments).map(a => a.tableId).sort(), ['t1', 't3'])
    get().undo()
    const lockedAssignment = Object.values(vendorAssignments).find(a => a.vendorId === locked.id)!
    assert.equal(get().dispatch({ type: 'CLEAR_VENDOR_ASSIGNMENTS', assignments: [lockedAssignment], timestamp: 1 }), false)
    get().setSelected(['t0'])
    get().setActiveTool('select')
    assert.equal(get().selectedIds.size, 0)
    assert.equal(get().clearSelectedVendorAssignments(), false)
    assert.deepEqual(get().vendorAssignments, vendorAssignments)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
