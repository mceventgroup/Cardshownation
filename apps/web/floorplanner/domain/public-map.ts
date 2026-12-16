import type { DocumentSlice } from '../lib/persistence'
import { vendorDisplayName } from '../lib/vendor-resolution'
import { vendorCategories, type InventoryCategory } from '../lib/inventory-categories'

function display(value:string, fallback:string) {
  const label = value.trim()
  return !label || /@|(?:\d[ .()-]*){7,}/.test(label) ? fallback : label.slice(0,90)
}

// Only this projection can leave the private editor. Never publish a document
// or copy entire objects here, even when a source field looks harmless.
export function publicMap(data:Pick<DocumentSlice,'settings'|'tables'|'vendors'|'vendorAssignments'>, token?:(id:string)=>string) {
  const assignments = new Map(Object.values(data.vendorAssignments).map(a=>[a.tableId,a.vendorId]))
  const keys = new Map<string,string>()
  const tables = Object.values(data.tables).map(t=>{
    const id = assignments.get(t.id)
    const vendor = id && !t.hold ? data.vendors[id] : undefined
    const name = vendor ? display(vendorDisplayName(vendor),'') : ''
    if (vendor && name && !keys.has(vendor.id)) keys.set(vendor.id, token?.(vendor.id) ?? String(keys.size+1))
    return { x:t.x,y:t.y,w:t.width,h:t.height,angle:t.rotation,round:t.shape==='round',
      label:t.hold?'':display(t.label,String(t.tableNumber)),name,
      ...(vendor && name ? { categories: vendorCategories(vendor) as InventoryCategory[] } : {}),
      ...(t.hold ? { held: true as const } : {}),
      key:vendor && name ? keys.get(vendor.id)! : '' }
  })
  return {title:display(data.settings.eventName,'Vendor map'),tables}
}
export type PublicMapData=ReturnType<typeof publicMap> & {inventory?:import('./inventory').ShowDates}

export function directory(map:PublicMapData) {
  const list = new Map<string,{key:string;name:string;labels:string[]}>()
  for (const t of map.tables) {
    if (!t.key) continue
    const entry = list.get(t.key) ?? {key:t.key,name:t.name,labels:[] as string[]}
    entry.labels.push(t.label)
    list.set(t.key,entry)
  }
  return [...list.values()].sort((a,b)=>a.name.localeCompare(b.name))
}
