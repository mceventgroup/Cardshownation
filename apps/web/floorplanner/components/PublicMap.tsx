'use client'

import { useMemo,useState } from 'react'
import { Achievements,Booth } from './MapInventory'
import { matches,type ShowInventory } from '../domain/inventory'
import { directory,type PublicMapData } from '../domain/public-map'
import CategoryMapControls from './CategoryMapControls'
import { CATEGORY_MAP_KEY, categoryMapFill, matchesCategory, type InventoryCategory } from '../lib/inventory-categories'

export default function PublicMap({map,focus='',url,inventory}:{inventory?:ShowInventory;map:PublicMapData;focus?:string;url?:string}) {
  const [q,search]=useState('')
  const [selected,choose]=useState(focus)
  const [zoom,scale]=useState(1)
  const vendors=useMemo(()=>directory(map),[map])
  const [buying,toggle]=useState(false)
  const [categoryView,setCategoryView]=useState<string|null>(null)
  const categoriesByVendor=useMemo(()=>{
    const result = new Map<string, InventoryCategory[]>()
    for (const table of map.tables) if (table.key && table.categories) result.set(table.key,table.categories)
    return result
  },[map])
  const categoryTables=useMemo(()=>map.tables.map(t=>({assigned:!!t.key,held:!!t.held,categories:t.categories??[]})),[map])
  const hasCategories=categoriesByVendor.size>0
  const matched=vendors.filter(v=>
    (!categoryView || matchesCategory(categoriesByVendor.get(v.key)??[],categoryView)) &&
    ((!buying&&(v.name+' '+v.labels.join(' ')).toLowerCase().includes(q.trim().toLowerCase())) ||
    matches(inventory?.listings[v.key]?.details,q,buying)))
  const found=vendors.find(v=>v.key===selected)
  const active=new Set(found?[found.key]:matched.map(v=>v.key))
  const box=useMemo(()=>{
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity
    for(const t of map.tables) {
      const pad=Math.hypot(t.w,t.h)
      left=Math.min(left,t.x-pad)
      right=Math.max(right,t.x+pad)
      top=Math.min(top,t.y-pad)
      bottom=Math.max(bottom,t.y+pad)
    }
    return [left,top,right-left,bottom-top].join(' ')
  },[map])
  if(!map.tables.length)return <p>Add tables to preview the map.</p>
  const btn='rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-blue-900 disabled:opacity-50'
  return <section className="rounded-xl border border-slate-200 bg-white p-4 text-slate-900">
    <h2 className="mb-3 text-xl font-bold">{map.title}</h2>
    {inventory&&<>
      <Achievements show={inventory} selected={selected} choose={choose}/>
      <div className="mb-2 flex gap-2">{['For sale','Vendors buying'].map((text,i)=><button key={text} className={btn+' aria-pressed:bg-blue-800 aria-pressed:text-white'} aria-pressed={buying===!!i} onClick={()=>{toggle(!!i);choose('');search('')}}>{text}</button>)}</div>
    </>}
    <div className="flex flex-wrap gap-2">
      <input aria-label="Find vendor or table" placeholder={inventory?buying?'Search vendor want lists':'Search vendors, tables, players, sets or cards':'Find vendor or table'} className="min-w-36 flex-1 rounded-lg border p-2" value={q} onChange={e=>{search(e.target.value);choose('')}}/>
      <button className={btn} disabled={zoom===1} aria-label="Zoom out" onClick={()=>scale(zoom-1)}>−</button>
      <button className={btn} disabled={zoom===4} aria-label="Zoom in" onClick={()=>scale(zoom+1)}>+</button>
      {hasCategories&&<button type="button" aria-pressed={!!categoryView} className={btn+' aria-pressed:bg-blue-800 aria-pressed:text-white'} onClick={()=>{setCategoryView(categoryView?null:CATEGORY_MAP_KEY);choose('')}}>Category map</button>}
      <button className={btn} onClick={()=>{search('');choose('');toggle(false);scale(1);setCategoryView(null)}}>Reset</button>
    </div>
    {categoryView&&<CategoryMapControls tables={categoryTables} value={categoryView} onChange={key=>{setCategoryView(key);choose('')}}/>}
    <p role="status" className="my-2 text-sm font-semibold">{found?found.name+' · '+found.labels.join(', '):selected?'Assignment no longer listed':matched.length+' vendors'}</p>
    {inventory&&found&&<Booth key={found.key} id={found.key} name={found.name+' · '+found.labels.join(', ')} show={inventory} close={()=>choose('')}/>}
    <div className="max-h-[55dvh] overflow-auto rounded-lg bg-slate-50">
      <svg aria-label="Vendor floor map" viewBox={box} style={{width:zoom*100+'%',minHeight:170}} className="block">
        {map.tables.map((t,i)=>{
          const hit=t.key && active.has(t.key)
          const fill=categoryView
            ? t.key && (selected||q||buying) && !hit ? '#e2e8f0' : categoryMapFill({assigned:!!t.key,held:!!t.held,categories:t.categories??[]},categoryView)
            : hit?(selected||q||buying?'#b45309':'#1d4ed8'):'#cbd5e1'
          const dark = !['#e2e8f0','#f8fafc','#94a3b8','#cbd5e1','#c4b5fd'].includes(fill)
          return <g key={i} transform={'translate('+t.x+' '+t.y+') rotate('+t.angle+')'} className={t.key?'cursor-pointer':''}
            onClick={()=>{if(t.key&&(!categoryView||matchesCategory(t.categories??[],categoryView)))choose(t.key)}}>
            <title>{[t.label,t.name].filter(Boolean).join(' · ')}</title>
            <rect width={t.w} height={t.h} rx={t.round?t.w/2:1} ry={t.round?t.h/2:1} fill={fill} stroke="white" vectorEffect="non-scaling-stroke"/>
            <text fontSize={Math.min(t.h*.65,t.w/(1+t.label.length*.65))} textAnchor="middle" dominantBaseline="central" x={t.w/2} y={t.h/2} fill={dark?'white':'#334155'}>{t.label}</text>
          </g>
        })}
      </svg>
    </div>
    <div className="mt-3 max-h-72 divide-y overflow-auto">
      {matched.map(v=><div key={v.key} className="flex flex-wrap items-center gap-2">
        <button aria-pressed={selected===v.key} className="flex flex-1 flex-wrap justify-between gap-2 px-2 py-3 text-left text-sm font-semibold aria-pressed:bg-amber-100" onClick={()=>choose(v.key)}>
          <span>{v.name}{inventory?.listings[v.key]?.details&&<span className="ml-2 text-xs text-teal-800">Inventory listed</span>}</span><span className="text-blue-800">{v.labels.join(', ')}</span>
        </button>
        {url && <a className="text-xs font-semibold text-blue-700 underline" href={url+'?vendor='+v.key} target="_blank" rel="noreferrer">Assignment link</a>}
      </div>)}
    </div>
  </section>
}
