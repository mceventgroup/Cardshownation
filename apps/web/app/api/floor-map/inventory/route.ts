import { NextResponse } from 'next/server'
import { getUserSession } from '@/lib/user-auth'
import { readJsonBodyLimited } from '@/lib/request-json'
import { enforceFloorplannerMutationRateLimit } from '@/lib/floorplanner-rate-limit'
import { changeInventory,type Change } from '@floorplanner/lib/server/map-inventory'

export async function POST(req:Request) {
  function fail(error:string,status:number) {return NextResponse.json({error},{status})}
  if(req.headers.get('x-map-request')!=='1'||(req.headers.has('sec-fetch-site')&&req.headers.get('sec-fetch-site')!=='same-origin'))
    return fail('Open the show map to continue.',403)
  const session=await getUserSession()
  if(!session) return fail('Sign in with a verified account.',401)
  const limit=await enforceFloorplannerMutationRateLimit(session.user.id)
  if(limit) return limit
  const input=await readJsonBodyLimited<Change>(req,12288).catch(()=>null)
  if(!input||typeof input.token!=='string'||!/^[a-f0-9-]{36}$/.test(input.token)||
      typeof input.key!=='string'||!/^[a-f0-9]{20}$/.test(input.key)) return fail('Invalid assignment.',400)
  const error=await changeInventory(input,session.user)
  return error?fail(error,400):NextResponse.json({ok:true})
}
