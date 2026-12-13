'use client'

import { useMemo,useState } from 'react'
import { directory,type PublicMapData } from '../domain/public-map'

export default function PublicMap({map,focus='',url}:{map:PublicMapData;focus?:string;url?:string}) {
  const [q,search]=useState('')
  const [selected,choose]=useState(focus)
  const [zoom,scale]=useState(1)
  const vendors=useMemo(()=>directory(map),[map])
  const matched=vendors.filter(v=>(v.name+' '+v.labels.join(' ')).toLowerCase().includes(q.trim().toLowerCase()))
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
    <div className="flex flex-wrap gap-2">
      <input aria-label="Find vendor or table" placeholder="Find vendor or table" className="min-w-36 flex-1 rounded-lg border p-2" value={q} onChange={e=>{search(e.target.value);choose('')}}/>
      <button className={btn} disabled={zoom===1} aria-label="Zoom out" onClick={()=>scale(zoom-1)}>−</button>
      <button className={btn} disabled={zoom===4} aria-label="Zoom in" onClick={()=>scale(zoom+1)}>+</button>
      <button className={btn} onClick={()=>{search('');choose('');scale(1)}}>Reset</button>
    </div>
    <p role="status" className="my-2 text-sm font-semibold">{found?found.name+' · '+found.labels.join(', '):selected?'Assignment no longer listed':matched.length+' vendors'}</p>
    <div className="max-h-[55dvh] overflow-auto rounded-lg bg-slate-50">
      <svg aria-label="Vendor floor map" viewBox={box} style={{width:zoom*100+'%',minHeight:170}} className="block">
        {map.tables.map((t,i)=>{
          const hit=t.key && active.has(t.key)
          const fill=hit?(selected||q?'#b45309':'#1d4ed8'):'#cbd5e1'
          return <g key={i} transform={'translate('+t.x+' '+t.y+') rotate('+t.angle+')'} className={t.key?'cursor-pointer':''}
            onClick={()=>{if(t.key)choose(t.key)}}>
            <title>{[t.label,t.name].filter(Boolean).join(' · ')}</title>
            <rect width={t.w} height={t.h} rx={t.round?t.w/2:1} ry={t.round?t.h/2:1} fill={fill} stroke="white" vectorEffect="non-scaling-stroke"/>
            <text fontSize={Math.min(t.h*.65,t.w/(1+t.label.length*.65))} textAnchor="middle" dominantBaseline="central" x={t.w/2} y={t.h/2} fill={hit?'white':'#334155'}>{t.label}</text>
          </g>
        })}
      </svg>
    </div>
    <div className="mt-3 max-h-72 divide-y overflow-auto">
      {matched.map(v=><div key={v.key} className="flex flex-wrap items-center gap-2">
        <button aria-pressed={selected===v.key} className="flex flex-1 flex-wrap justify-between gap-2 px-2 py-3 text-left text-sm font-semibold aria-pressed:bg-amber-100" onClick={()=>choose(v.key)}>
          <span>{v.name}</span><span className="text-blue-800">{v.labels.join(', ')}</span>
        </button>
        {url && <a className="text-xs font-semibold text-blue-700 underline" href={url+'?vendor='+v.key} target="_blank" rel="noreferrer">Assignment link</a>}
      </div>)}
    </div>
  </section>
}
