// Synthetic source only. Exercise the real target SQL, pagination and transaction rollback.
const assert = require('node:assert/strict')
const { Prisma } = require('../packages/db/generated/postgres-client')
const { PrismaClient } = require('../packages/db/generated/prisma-client')
const { copyModels } = require('../packages/db/prisma/mariadb/copy-postgres-data.cjs')
const url = new URL(process.env.DATABASE_URL)
assert.equal(url.protocol, 'mysql:')
assert.equal(url.hostname, '127.0.0.1')
assert.equal(url.pathname, '/csn_rehearsal')
const target = new PrismaClient()
const date = new Date('2026-01-01T00:00:00.123Z')
const layouts = ['A','B'].map((id,i)=>({
  id, name:'Test '+id, data:{privateNotes:'sample',points:Array.from({length:1200},(_,k)=>k/37)}, tableCount:1, vendorCount:0, revision:3,
  ownerUserId:'sample-owner', ownerRole:'ORGANIZER', createdAt:date, savedAt:date,
  collaborators:i ? ['staff-a','staff-b'] : [], publicKey:i ? 'a7b31ef3-737c-44b8-8644-8cd86f2a991f' : null,
  publishedMap:i ? {title:'Map',tables:[{label:'A'}]} : null, publishedRevision:i ? 2 : null,
}))
const columns = Prisma.dmmf.datamodel.models.flatMap(m=>m.fields.filter(f=>f.kind!=='object')
  .map(f=>({table:m.dbName??m.name,column:f.dbName??f.name})))
for (const column of ['id','name','data','table_count','vendor_count','created_at','saved_at','owner_user_id',
  'owner_role','revision','collaborators','public_key','published_map','published_revision']) {
  columns.push({table:'floorplanner_cloud_layouts',column})
}
function source(mismatch) {
  const mock = { $queryRaw: async (parts,...params)=>{
    const sql=parts.join('?')
    if(sql.includes('information_schema')) return columns
    if(sql.includes('COUNT(*)')) return [{count:layouts.length+Number(mismatch)}]
    if(sql.includes('FROM floorplanner_cloud_layouts')) {
      const after=params.find(p=>p?.strings?.join('').includes('WHERE id >'))?.values[0]
      return layouts.filter(r=>!after||r.id>after).slice(0,1).map(row=>({
        ...row, data:JSON.stringify(row.data), publishedMap:row.publishedMap && JSON.stringify(row.publishedMap), createdExact:'2026-01-01 00:00:00.123456', savedExact:'2026-01-01 00:00:00.123987',
      }))
    }
    throw Error('Unexpected query')
  } }
  for (const {name} of Prisma.dmmf.datamodel.models) {
    const rows=name==='State'?[{id:'KS',name:'Kansas',slug:'kansas',seoBlurb:null}]:[]
    if(name==='Venue') {
      for(const label of ['Example Hall','EXAMPLE HALL']) {
        rows.push({id:label, name:label, address1:'123 Test', address2:null, city:'Sample', state:'KS',
          postalCode:null, latitude:null, longitude:null, parkingInfo:null, loadInInfo:null,
          createdAt:date, updatedAt:date})
      }
    }
    mock[name[0].toLowerCase()+name.slice(1)]={count:async()=>rows.length,findMany:async({where})=>where?[]:rows}
  }
  return mock
}
async function run() {
  for(const mismatch of [false,true]) {
    const counts={}
    await assert.rejects(target.$transaction(async tx=>{
      await copyModels(source(mismatch),tx,counts)
      assert.equal(counts.State,1)
      assert.equal(counts.Venue,2)
      const q='example hall'
      const matches=await tx.$queryRaw`SELECT id FROM Venue WHERE LOCATE(${q}, name COLLATE utf8mb4_unicode_ci)>0`
      assert.equal(matches.length,2)
      assert.equal(counts.PersonalFloorplan,2)
      assert.equal(Object.keys(counts).length,27)
      const raw=await tx.$queryRaw`SELECT id, CAST(data AS CHAR CHARACTER SET utf8mb4) AS rawData FROM floorplanner_cloud_layouts ORDER BY id`
      const saved=await tx.personalFloorplan.findMany({orderBy:{id:'asc'}})
      for (const [i,r] of raw.entries()) {
        assert.equal(r.rawData,JSON.stringify(layouts[i].data))
        assert.deepEqual({...saved[i],data:JSON.parse(r.rawData)},layouts[i])
      }
      const times = await tx.$queryRaw`SELECT MICROSECOND(created_at) AS a, MICROSECOND(saved_at) AS b FROM floorplanner_cloud_layouts`
      assert.ok(times.every(t=>Number(t.a) === 123456 && Number(t.b) === 123987))
      throw Error('End dry run')
    }),mismatch?/PostgreSQL row count differs for PersonalFloorplan/:/End dry run/)
    assert.equal(await target.venue.count(),0)
    assert.equal(await target.state.count(),0)
    assert.equal(await target.personalFloorplan.count(),0)
  }
  console.log('PASS: synthetic source, 27 model checks, paged shared maps, verified rollback and forced mismatch rollback')
}
run().catch(e=>{ console.error(e);process.exitCode=1 }).finally(()=>target.$disconnect())
