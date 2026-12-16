import test from 'node:test'
import assert from 'node:assert/strict'

import {
  clearAllLayouts,
  detachActiveLayout,
  saveToLocalStorage,
  loadFromLocalStorage,
  deleteLayout,
  duplicateLayout,
  listLayouts,
  loadLayout,
  renameLayout,
  saveLayoutAs,
  type DocumentSlice,
} from './persistence'
import { matchesWorkspace, WORKSPACE_HEADER, configureFloorplannerRuntime, staffDraftNamespace } from './runtime'
import { forgetDeviceWorkspace, prepareDraftScope, useEditorStore } from '../store/index'
import { DEFAULT_SETTINGS } from './defaults'
import type { TableId, VendorId } from '../domain/types'

class MemoryStorage implements Storage {
  private values = new Map<string, string>()

  get length() { return this.values.size }
  clear() { this.values.clear() }
  getItem(key: string) { return this.values.get(key) ?? null }
  key(index: number) { return [...this.values.keys()][index] ?? null }
  removeItem(key: string) { this.values.delete(key) }
  setItem(key: string, value: string) { this.values.set(key, value) }
}

function makeProject(): DocumentSlice {
  const tableId = 'table-1' as TableId
  const vendorId = 'vendor-1' as VendorId
  return {
    tables: {
      [tableId]: {
        id: tableId,
        roomId: 'R1',
        tableNumber: 1,
        displayId: '1',
        x: 48,
        y: 48,
        width: 72,
        height: 30,
        rotation: 0,
        shape: 'rectangle',
        label: '1',
        labelOverridden: false,
        rowId: null,
        sectionId: null,
        order: 0,
        premium: false,
      },
    },
    rows: {},
    sections: {},
    vendors: {
      [vendorId]: {
        id: vendorId,
        name: 'Test Vendor',
        firstName: null,
        lastName: null,
        companyName: 'Test Vendor Co.',
        email: 'vendor@example.com',
        tablesNeeded: 1,
        tableSize: '6 ft',
        inventory: 'Sports cards',
        category: 'Standard',
        paymentStatus: 'paid',
        notes: null,
        premium: false,
        cases: 0,
      },
    },
    vendorAssignments: {},
    room: null,
    doors: {},
    settings: { ...DEFAULT_SETTINGS, eventName: 'Workflow Test Show' },
    backgroundImages: {},
  }
}

test('device project workflow saves, duplicates, renames, opens, and deletes safely', () => {
  const previousStorage = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: new MemoryStorage(),
  })

  try {
    const originalId = saveLayoutAs('Main Hall', makeProject())
    const copyId = duplicateLayout(originalId)
    assert.ok(copyId)

    renameLayout(copyId, 'Main Hall - Saturday')
    const layouts = listLayouts()
    assert.deepEqual(layouts.map(layout => layout.name), ['Main Hall', 'Main Hall - Saturday'])

    const reopened = loadLayout(copyId)
    assert.equal(reopened?.settings.eventName, 'Workflow Test Show')
    assert.equal(Object.keys(reopened?.tables ?? {}).length, 1)

    deleteLayout(originalId)
    assert.deepEqual(listLayouts().map(layout => layout.name), ['Main Hall - Saturday'])
    assert.ok(loadLayout(copyId))
  } finally {
    clearAllLayouts()
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: previousStorage,
    })
  }
})


test('detaching an opened plan prevents autosave from overwriting the previous show', () => {
  const previousStorage = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: new MemoryStorage() })
  try {
    const original = makeProject()
    const id = saveLayoutAs('Saturday', original)
    detachActiveLayout()
    const next = { ...original, tables: {}, settings: { ...original.settings, eventName: 'Sunday' } }
    assert.equal(saveToLocalStorage(next), null)
    assert.equal(loadFromLocalStorage()?.settings.eventName, 'Sunday')
    assert.equal(Object.keys(loadLayout(id)!.tables).length, 1)
  } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previousStorage }) }
})

test('account and show switches isolate drafts, cloud links, history and pending imports', () => {
  const old = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', {configurable:true,value:new MemoryStorage()})
  const first = staffDraftNamespace('admin','alice','show1')
  const next = staffDraftNamespace('admin','bob','show1')
  const change = (storageNamespace:string) => {
    prepareDraftScope(storageNamespace)
    configureFloorplannerRuntime({storageNamespace})
  }
  try {
    change('show-show1')
    saveLayoutAs('Legacy',makeProject())
    change(first)
    assert.equal(loadFromLocalStorage(), null)
    saveLayoutAs('Alice',makeProject())
    useEditorStore.setState({hasHydratedFromStorage:true})
    useEditorStore.getState().loadDocumentSlice(makeProject(),{source:'cloud',cloudLayout:{id:'one',name:'Alice',revision:1}})
    useEditorStore.getState().startImportSession('Company,Quantity\nPrivate,2')
    change(next)
    assert.equal(loadFromLocalStorage(),null)
    assert.deepEqual(listLayouts(),[])
    assert.equal(useEditorStore.getState().importSession,null)
    assert.equal(useEditorStore.getState().activeCloudLayoutId,null)
    assert.deepEqual(useEditorStore.getState().vendors,{})
    assert.equal(useEditorStore.getState().history.past.length,0)
    change(staffDraftNamespace('admin','alice','show2'))
    assert.equal(loadFromLocalStorage(),null)
    change(first)
    assert.ok(loadFromLocalStorage())
    assert.ok(localStorage.getItem('floorplanner:show-show1:layout'))
  } finally {
    change('default')
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:old})
  }
})

test('old tabs cannot follow a new account, role or show session', () => {
  const headers = new Headers({[WORKSPACE_HEADER]: staffDraftNamespace('admin','alice','a/b')})
  assert.ok(matchesWorkspace(headers,'alice','admin','a/b'))
  assert.ok(!matchesWorkspace(headers,'bob','admin','a/b'))
  assert.ok(!matchesWorkspace(headers,'alice','promoter','a/b'))
  assert.ok(!matchesWorkspace(headers,'alice','admin','a'))
  assert.ok(!matchesWorkspace(new Headers(),'alice','admin'))
  headers.set(WORKSPACE_HEADER,'account-alice')
  assert.ok(matchesWorkspace(headers,'alice','fan'))
  assert.ok(!matchesWorkspace(headers,'bob','fan'))
  assert.ok(!matchesWorkspace(headers,'alice','admin','a/b'))
})

test('forget device removes this scope including orphaned layouts and cancels delayed writes', async () => {
  const old = globalThis.localStorage
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:new MemoryStorage()})
  const scope = staffDraftNamespace('moderator','one')
  try {
    prepareDraftScope(scope)
    configureFloorplannerRuntime({storageNamespace:scope})
    localStorage.setItem('floorplanner:account-other:layout','other')
    localStorage.setItem('floorplanner:'+scope+':layouts:orphan','private')
    saveLayoutAs('Draft',makeProject())
    useEditorStore.setState({hasHydratedFromStorage:true})
    useEditorStore.getState().loadDocumentSlice(makeProject(),{source:'cloud',cloudLayout:{id:'one',name:'Private',revision:1}})
    useEditorStore.getState().startImportSession('Company,Quantity\nPrivate,2')
    await forgetDeviceWorkspace()
    await new Promise(resolve => setTimeout(resolve,550))
    assert.equal(localStorage.length,1)
    assert.equal(localStorage.getItem('floorplanner:account-other:layout'),'other')
    assert.equal(useEditorStore.getState().importSession,null)
    assert.deepEqual(useEditorStore.getState().vendors,{})
  } finally {
    prepareDraftScope('default')
    configureFloorplannerRuntime({storageNamespace:'default'})
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:old})
  }
})
