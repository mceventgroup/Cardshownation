import { Prisma } from '@csn/db'
import { db } from '@/lib/db'
import { readStringArray } from '@/lib/db-json'
import { isVerdict,parseDetails,showDay,vendorBadges,type Counts,type ShowInventory,type ShowDates } from '../../domain/inventory'
import type { PublicMapData } from '../../domain/public-map'

type Viewer={id:string;email:string}
function version(dates:ShowDates,confirmed:Date|null) {
  return dates.start+'/'+(confirmed?.toISOString()??'new')
}
function isStaff(row:{ownerUserId:string|null;collaborators:unknown},viewer?:Viewer) {
  return !!viewer && (row.ownerUserId===viewer.id||readStringArray(row.collaborators).includes(viewer.id))
}

export async function loadInventory(token:string,dates:ShowDates,viewer?:Viewer):Promise<ShowInventory|undefined> {
  const row=await db.personalFloorplan.findUnique({
    where:{publicKey:token},
    select:{ownerUserId:true,collaborators:true,listings:{where:{active:true},select:{
      id:true,vendorKey:true,email:true,confirmedAt:true,details:true,
      responses:{where:{userId:viewer?.id??''},select:{verdict:true}},
    }}},
  })
  if(!row) return
  const totals=await db.mapResponse.groupBy({
    by:['listingId','verdict'],where:{listingId:{in:row.listings.map(l=>l.id)}},_count:true,
  })
  const byListing=new Map<string,Counts>()
  for(const t of totals) {
    const counts=byListing.get(t.listingId)??{yes:0,partial:0,no:0,sold:0}
    if(isVerdict(t.verdict)) counts[t.verdict]=t._count
    byListing.set(t.listingId,counts)
  }
  const today=showDay()
  const listings:ShowInventory['listings']={}
  for(const l of row.listings) {
    const editable=l.email===viewer?.email.trim().toLowerCase()
    const details=parseDetails(l.details)
    const confirmed=l.confirmedAt?showDay(l.confirmedAt):null
    const counts=byListing.get(l.id)??{yes:0,partial:0,no:0,sold:0}
    const verdict=l.responses[0]?.verdict
    if(!editable&&!details&&!isVerdict(verdict)) continue
    listings[l.vendorKey]={
      editable,details,confirmed,version:version(dates,l.confirmedAt),
      badges:details&&confirmed?vendorBadges(details,confirmed,today,dates,counts):[],
      ...(editable?{counts}:{}),
      ...(isVerdict(verdict)?{response:verdict}:{}),
    }
  }
  return {token,dates,today,listings,signedIn:!!viewer,staff:isStaff(row,viewer)}
}

export type Change={token:string;key:string;version:string;action:string;details?:unknown;verdict?:unknown}

export async function changeInventory(input:Change,viewer:Viewer) {
  const {token,key,action}=input
  return db.$transaction(async tx=>{
    // Serialize with publication so a replaced assignment cannot accept an old form.
    const [row]=await tx.$queryRaw<{id:string;ownerUserId:string|null;collaborators:string;published:string}[]>`
      SELECT id, owner_user_id AS ownerUserId, CAST(collaborators AS CHAR) AS collaborators,
        CAST(published_map AS CHAR CHARACTER SET utf8mb4) AS published
      FROM floorplanner_cloud_layouts WHERE public_key=${token} FOR UPDATE
    `
    const dates:ShowDates|undefined=row?.published?(JSON.parse(row.published) as PublicMapData).inventory:undefined
    if(!dates) return 'Inventory is unavailable on this map.'
    const today=showDay()
    const listing=await tx.mapListing.findFirst({where:{layoutId:row.id,active:true,vendorKey:key}})
    if(!listing) return 'This assignment is unavailable. Refresh the map.'
    if(input.version!==version(dates,listing.confirmedAt)) return 'This listing changed. Refresh the map and try again.'
    const own=viewer.email.trim().toLowerCase()===listing.email
    if(action==='remove' && own) {
      await tx.mapListing.update({where:{id:listing.id},data:{details:Prisma.DbNull,confirmedAt:null}})
      return null
    }
    if(today>dates.end) return 'This show has ended.'
    if(action==='save' && own) {
      const details=parseDetails(input.details)
      if(!details) return 'Include inventory for sale. Leave out links, emails and phone numbers.'
      await tx.mapListing.update({where:{id:listing.id},data:{details,confirmedAt:new Date()}})
      return null
    }
    if(action==='respond' && isVerdict(input.verdict) && !own &&
        !isStaff({...row,collaborators:JSON.parse(row.collaborators)},viewer)) {
      if(today<dates.start||!listing.confirmedAt) return 'Check a listed booth during the show.'
      const ids={listingId:listing.id,userId:viewer.id}
      const verdict=input.verdict
      await tx.mapResponse.upsert({where:{listingId_userId:ids},create:{...ids,verdict},update:{verdict}})
      return null
    }
    return 'You cannot make that change for this booth.'
  })
}
