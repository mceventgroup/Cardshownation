// Only a private import may rewrite imported links, inside the same transaction as the copy.
const { createHash } = require('node:crypto')
const published = require('../docs/hostinger-flyer-hashes.json')

const { isDeepStrictEqual } = require('node:util')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const trustedStore = new URL(Object.keys(published)[0]).origin
const maxBytes = 10 * 1024 * 1024

async function downloadSubmission(url) {
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) })
  const bytes = []
  let length = 0
  if (!response.ok || !response.body || response.headers.get('content-type')?.split(';')[0] !== 'image/webp' ||
      Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw Error('Invalid submitted image response')
  }
  for await (const block of response.body) {
    length += block.length
    if (length > maxBytes) throw Error('Oversized submission')
    bytes.push(block)
  }
  return Buffer.concat(bytes)
}

async function copySubmissionAssets(tx, expected, download) {
  const hashes = new Map(Object.entries(expected))
  const rows = await tx.$queryRaw`SELECT id FROM ShowSubmission
    WHERE JSON_EXTRACT(payloadJson, '$.flyerImageUrl') IS NOT NULL`
  let updated = 0
  for (const { id } of rows) {
    const select = { payloadJson: true, updatedAt: true, status: true }
    const original = await tx.showSubmission.findUniqueOrThrow({ where: { id }, select })
    const url = original.payloadJson.flyerImageUrl
    if (!url) continue
    if (typeof url !== 'string' || !url.startsWith(trustedStore + '/flyers/') ||
        !/^[a-z0-9_-]+\.webp$/i.test(url.slice((trustedStore + '/flyers/').length))) {
      throw Error('Review unrecognized submission flyer URL')
    }
    if (!hashes.has(url)) {
      const content = await download(url)
      const sharp = require(require.resolve('sharp', { paths: [require('node:path').resolve(__dirname, '../apps/web')] }))
      const img = sharp(content, { limitInputPixels: 1200 * 1600, failOn: 'warning' })
      const info = await img.metadata()
      if (info.format !== 'webp' || info.width !== 1200 || info.height !== 1600 || (info.pages ?? 1) !== 1) {
        throw Error('Invalid submission flyer')
      }
      await img.stats()
      const hash = digest(content)
      await tx.flyerAsset.createMany({ data: [{ hash, content }], skipDuplicates: true })
      const stored = await tx.flyerAsset.findUniqueOrThrow({ where: { hash } })
      if (digest(stored.content) !== hash) throw Error('Submission asset mismatch')
      hashes.set(url, hash)
    }
    const payloadJson = { ...original.payloadJson, flyerImageUrl: '/uploads/flyers/' + hashes.get(url) + '.webp' }
    const result = await tx.showSubmission.update({
      where: { id }, data: { payloadJson, updatedAt: original.updatedAt }, select
    })
    if (!isDeepStrictEqual(result, { ...original, payloadJson })) throw Error('Submission mismatch')
    updated++
  }
  return { submissions: updated, files: new Set(hashes.values()).size }
}

async function copyPublishedAssets(media, tx, expected = published, download = downloadSubmission) {
  const expectedHashes = new Set(Object.values(expected))
  if (expectedHashes.size === 0) throw Error('Empty asset manifest')
  let mapped = 0
  for (const hash of expectedHashes) {
    if (!/^[0-9a-f]{64}$/.test(hash)) throw Error('Malformed digest')
    const asset = await media.flyerAsset.findUnique({ where: { hash } })
    if (!asset || digest(asset.content) !== hash) throw Error('Source asset mismatch')
    await tx.flyerAsset.createMany({ data: [asset], skipDuplicates: true })
    const stored = await tx.flyerAsset.findUniqueOrThrow({ where: { hash } })
    if (digest(stored.content) !== hash) throw Error('Stored asset mismatch')
  }
  const shows = await tx.show.findMany({
    where: { flyerImageUrl: { not: null } },
    select: { id: true, flyerImageUrl: true, updatedAt: true }
  })
  for (const { id, flyerImageUrl, updatedAt } of shows) {
    const hash = expected[flyerImageUrl]
    if (!expectedHashes.has(hash)) throw Error('Refresh the flyer manifest before switching')
    const path = '/uploads/flyers/' + hash + '.webp'
    const changed = await tx.show.update({
      where: { id }, data: { flyerImageUrl: path, updatedAt },
      select: { flyerImageUrl: true, updatedAt: true }
    })
    if (changed.flyerImageUrl !== path || +changed.updatedAt !== +updatedAt) throw Error('Listing link mismatch')
    mapped++
  }
  return { listings: mapped, ...await copySubmissionAssets(tx, expected, download) }
}

module.exports = { copyPublishedAssets }
