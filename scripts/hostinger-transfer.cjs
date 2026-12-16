// Offline job only. No requests, routes or public access to the imported data.
// The web app keeps using its read-only staging database until cutover.
const { PrismaClient: Pg, Prisma } = require('../packages/db/generated/postgres-client')
const { PrismaClient: My } = require('../packages/db/generated/prisma-client')
const { copyModels } = require('../packages/db/prisma/mariadb/copy-postgres-data.cjs')
const { copyPublishedAssets } = require('./copy-published-assets.cjs')
const rollback = Symbol('verification complete')
const opts = { maxWait: 10000, timeout: 900000 }
let phase = 'configuration'

async function main() {
  const mode = process.argv[2]
  const source = new URL(process.env.SOURCE_POSTGRES_URL)
  const destination = new URL(process.env.TARGET_MARIADB_URL)
  const staging = new URL(process.env.DATABASE_URL)
  if (process.argv.length !== 3 || !['verify','apply'].includes(mode) ||
      process.env.CSN_STAGING !== '1' || source.protocol !== 'postgresql:' ||
      !source.hostname.endsWith('.neon.tech') || source.hostname.includes('-pooler.') ||
      source.pathname !== '/neondb' || source.searchParams.get('sslmode') !== 'require' ||
      !/^csn_transfer_[a-z0-9]+$/.test(source.username) ||
      ![destination,staging].every(url=>url.protocol === 'mysql:' && ['127.0.0.1','localhost'].includes(url.hostname)) ||
      !/^\/u[0-9]+_csn_production$/.test(destination.pathname) ||
      staging.pathname !== destination.pathname.replace('_production','_staging')) throw Error('configuration')
  const pg = new Pg({datasources:{db:{url:source.href}}})
  const db = new My({datasources:{db:{url:destination.href}}})
  const media = new My({datasources:{db:{url:staging.href}}})
  const counts = {}
  try {
    phase = 'target checks'
    const [ready] = await db.$queryRaw`SELECT COUNT(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL`
    if (Number(ready.n) !== 5 || await db.flyerAsset.count()) throw Error('Invalid migration history')
    phase = 'staging media'
    if (await media.user.count() || await media.personalFloorplan.count() || await media.flyerAsset.count() < 1) throw Error('Wrong media source')
    phase = 'source connection'
    await pg.$transaction(async sourceTx=>{
      await sourceTx.$executeRaw`SET TRANSACTION READ ONLY`
      const [guard] = await sourceTx.$queryRaw`SELECT current_setting('transaction_read_only') AS ro, has_table_privilege(current_user, 'public."User"', 'UPDATE') AS writable`
      if (guard.ro !== 'on' || guard.writable) throw Error('Requires a read-only source')
      phase = 'record comparison'
      await db.$transaction(async tx=>{
        await copyModels(sourceTx,tx,counts)
        if (!counts.User || !counts.Show || !counts.PersonalFloorplan || !await tx.user.count({where:{role:'ADMIN'}})) throw Error('Missing records')
        phase = 'media verification'
        const assets = await copyPublishedAssets(media,tx)
        console.log('CSN verified totals',JSON.stringify({counts,assets}))
        if(mode === 'verify') throw rollback
      }, opts)
    }, {...opts,isolationLevel:Prisma.TransactionIsolationLevel.RepeatableRead})
    console.log('CSN verified import committed')
  } catch(error) {
    if(error !== rollback) throw error
    if(await db.user.count() || await db.show.count() || await db.personalFloorplan.count() || await db.flyerAsset.count() || await db.showSubmission.count()) throw Error('Rollback check failed')
    console.log('CSN verified import rolled back')
  } finally {
    await Promise.allSettled([pg.$disconnect(),db.$disconnect(),media.$disconnect()])
  }
}
main().catch(error=>{
  const code = /^P[0-9]{4}$/.test(error?.code) ? error.code : 'check'
  console.error('CSN migration stopped',phase,code)
  process.exitCode = 1
})
