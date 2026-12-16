// Only run against two disposable local databases with the public assets in csn_assets.
const assert = require('node:assert/strict')
const { PrismaClient } = require('../packages/db/generated/prisma-client')
const { copyPublishedAssets } = require('./copy-published-assets.cjs')
const manifest = require('../docs/hostinger-flyer-hashes.json')
const url = new URL(process.env.DATABASE_URL)
assert.equal(url.protocol,'mysql:')
assert.equal(url.hostname,'127.0.0.1')
assert.equal(url.pathname,'/csn_rehearsal')
const target = new PrismaClient()
url.pathname = '/csn_assets'
const media = new PrismaClient({ datasources:{ db:{ url:url.href } } })
async function run(){
  assert.equal(await target.show.count(),0)
  assert.equal(await target.flyerAsset.count(),0)
  const at = new Date('2026-12-10T00:00:00Z')
  const sample = await require('sharp')({ create: {width:1200,height:1600,channels:3,background:'#778899'} }).webp().toBuffer()
  const extra = new URL('/flyers/submitted-test.webp',Object.keys(manifest)[0]).href
  for(const failure of ['normal','invalid url','missing file','bad store','bad bytes']){
    await assert.rejects(target.$transaction(async tx=>{
      const rows=Object.keys(manifest).map((url,n)=>({
        id:'test'+n,slug:'test'+n,title:'test',state:'KS',city:'Sample',startDate:at,endDate:at,
        status:'APPROVED',categories:[],updatedAt:at,flyerImageUrl:url
      }))
      if(failure==='invalid url') rows[0].flyerImageUrl='https://example.invalid/changed.webp'
      await tx.show.createMany({data:rows})
      const pending = {submitterName:'Fixture',submitterEmail:'test@example.invalid',updatedAt:at,status:'PENDING'}
      const payloadJson={showName:'Synthetic',flyerImageUrl:failure==='bad store'?'https://example.invalid/flyers/test.webp':extra}
      await tx.showSubmission.create({data:{...pending,id:'pending-test',payloadJson}})
      await tx.showSubmission.create({data:{...pending,id:'published-test',payloadJson:{flyerImageUrl:rows[1].flyerImageUrl}}})
      const expected = {...manifest}
      if(failure==='missing file') expected[Object.keys(expected).at(-1)]='0'.repeat(64)
      const result=await copyPublishedAssets(media,tx,expected,async url=>{
        assert.equal(url,extra)
        return failure==='bad bytes'?Buffer.from('broken'):sample
      })
      assert.equal(result.listings,rows.length)
      assert.equal(result.files,19)
      assert.equal(result.submissions,2)
      const pendingCopy=await tx.showSubmission.findUniqueOrThrow({where:{id:'pending-test'}})
      assert.equal(pendingCopy.status,'PENDING')
      assert.equal(pendingCopy.payloadJson.showName,'Synthetic')
      assert.equal(+pendingCopy.updatedAt,+at)
      assert.equal(pendingCopy.payloadJson.flyerImageUrl,'/uploads/flyers/'+require('node:crypto').createHash('sha256').update(sample).digest('hex')+'.webp')
      for(const row of rows) {
        const saved=await tx.show.findUniqueOrThrow({where:{id:row.id}})
        assert.equal(saved.flyerImageUrl,'/uploads/flyers/'+manifest[row.flyerImageUrl]+'.webp')
        assert.equal(+saved.updatedAt,+at)
      }
      throw Error('Complete comparison')
    }, {timeout:60000}),failure==='normal'?/Complete comparison/:failure==='missing file'?/Source asset mismatch/:failure==='bad store'?/unrecognized submission/:failure==='bad bytes'?/unsupported image format/:/Refresh the flyer manifest/)
    assert.equal(await target.showSubmission.count(),0)
    assert.equal(await target.show.count(),0)
    assert.equal(await target.flyerAsset.count(),0)
  }
  console.log('PASS local asset and URL copy, preserved timestamps and pending review status, five successful rollbacks')
}
run().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>Promise.allSettled([media.$disconnect(),target.$disconnect()]))
