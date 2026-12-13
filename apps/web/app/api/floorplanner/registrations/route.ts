import { NextRequest, NextResponse } from 'next/server'
import { getFloorplannerWorkspaceSession } from '@/lib/floorplanner-workspace-auth'
import { enforceFloorplannerMutationRateLimit } from '@/lib/floorplanner-rate-limit'
import { readJsonBodyLimited } from '@/lib/request-json'
import { matchesWorkspace } from '@floorplanner/lib/runtime'
import { productIds,registrations } from '@floorplanner/lib/server/kcs-registrations'

function fail(error:string,status:number) { return NextResponse.json({error},{status}) }

export async function POST(req: NextRequest) {
  const session=await getFloorplannerWorkspaceSession()
  if(session?.role!=='ADMIN'||!matchesWorkspace(req.headers,session.user.id,'admin'))
    return fail('Admin workspace required.',403)
  const key=process.env.KCS_WC_CONSUMER_KEY
  const secret=process.env.KCS_WC_CONSUMER_SECRET
  if(!key||!secret||process.env.KCS_WC_PLANNER_USER_ID!==session.user.id)
    return fail('Kansas Card Show is not connected for this account. Choose an export file instead.',403)
  const limit=await enforceFloorplannerMutationRateLimit(session.user.id)
  if(limit)return limit
  const input=await readJsonBodyLimited<{products:string}>(req,1024).catch(()=>null)
  const ids=productIds(input?.products)
  if (!ids.length) return fail('Enter up to ten WooCommerce product IDs separated by commas.',400)
  try {
    const result=await registrations(ids,{key,secret})
    if (!result.count) return fail('No registrations found. Check the product IDs.',404)
    return NextResponse.json(result,{headers:{'Cache-Control':'private, no-store'}})
  } catch {
    return fail('Could not retrieve a complete order list. Check the store connection or use an export file.',502)
  }
}
