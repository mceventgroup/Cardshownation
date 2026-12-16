import { NextRequest,NextResponse } from 'next/server'
import { showDates } from '@floorplanner/domain/inventory'
import { db } from '@/lib/db'
import { readJsonBodyLimited } from '@/lib/request-json'
import { getFloorplannerWorkspaceSession } from '@/lib/floorplanner-workspace-auth'
import { enforceFloorplannerMutationRateLimit } from '@/lib/floorplanner-rate-limit'
import { matchesWorkspace } from '@floorplanner/lib/runtime'
import { authorizeCloudRequest,isCloudSessionConfigured } from '@floorplanner/lib/server/cloud-auth'
import { isCloudSaveConfigured,sharing,setCollaborator,publishLayout,unpublishLayout } from '@floorplanner/lib/server/cloud-layout-store'

function fail(error:string,status=400) {return NextResponse.json({error},{status})}

export async function POST(req:NextRequest) {
  const session=await getFloorplannerWorkspaceSession()
  if (!session || !matchesWorkspace(req.headers,session.user.id,session.role.toLowerCase())
    || !isCloudSaveConfigured() || !isCloudSessionConfigured() || !authorizeCloudRequest(req))
    return fail('Sign back in to this workspace.',401)
  const limit=await enforceFloorplannerMutationRateLimit(session.user.id)
  if (limit) return limit
  const body=await readJsonBodyLimited<{id:string;action:string;revision?:number;email?:string;staff?:string;start?:string;end?:string}>(req,2048).catch(()=>null)
  if (!body || typeof body.id!=='string' || !body.id || body.id.length>200) return fail('Choose a saved layout.')
  const {id,action,revision}=body
  const owner={userId:session.user.id,role:session.role,maxCloudProjects:session.maxCloudProjects}
  try {
    const current=await sharing(id,owner)
    if(!current) return fail('Only the owner of this account layout can publish or manage access.',403)
    switch(action) {
      case 'status': break
      case 'grant': {
        if(typeof body.email!=='string' || body.email.length>254) return fail('Enter an email address.')
        const user=await db.user.findUnique({where:{email:body.email.trim().toLowerCase()},select:{id:true,emailVerifiedAt:true}})
        if (!user?.emailVerifiedAt || user.id===session.user.id || !await setCollaborator(id,owner,user.id,true))
          return fail('Check the verified account address, existing staff and 25-person limit.')
        break
      }
      case 'revoke':
        if (typeof body.staff!=='string' || !current.collaborators.includes(body.staff)) return fail('Select an existing staff member.')
        await setCollaborator(id,owner,body.staff,false)
        break
      case 'publish': {
        const dates=showDates(body.start,body.end)
        if((body.start!==undefined||body.end!==undefined)&&!dates) return fail('Choose valid show dates up to seven days apart, including the first day.')
        if (!revision || revision!==current.revision || !await publishLayout(id,owner,revision,current.public_key,dates??undefined))
          return fail('The saved map changed. Reopen the account copy and review it again.',409)
        break
      }
      case 'unpublish': await unpublishLayout(id,owner);break
      default: return fail('Unknown action.')
    }
    const latest=action==='status'?current:await sharing(id,owner)
    if (!latest) return fail('Layout unavailable.',404)
    const staff=latest.collaborators.length?await db.user.findMany({where:{id:{in:latest.collaborators}},select:{id:true,email:true}}):[]
    return NextResponse.json({staff,key:latest.public_key,map:latest.published_map,revision:latest.revision,published:latest.published_revision},
      {headers:{'Cache-Control':'private, no-store'}})
  } catch { return fail('Sharing unavailable. Refresh the account copy before retrying.',503) }
}
