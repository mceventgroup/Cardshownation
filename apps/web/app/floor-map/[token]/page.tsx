import { notFound } from 'next/navigation'
import PublicMap from '@floorplanner/components/PublicMap'
import { publishedMap } from '@floorplanner/lib/server/cloud-layout-store'

export const dynamic='force-dynamic'
export const metadata={title:'Vendor map',robots:{index:false,follow:false},referrer:'no-referrer' as const}

export default async function Page({params, searchParams}:{
  params:Promise<{token:string}>
  searchParams:Promise<{vendor?:string|string[]}>
}) {
  const {token}=await params
  const {vendor}=await searchParams
  const map=await publishedMap(token)
  if(!map) notFound()
  return <main className="mx-auto max-w-5xl px-3 py-6"><PublicMap map={map} focus={typeof vendor==='string'?vendor:''}/></main>
}
