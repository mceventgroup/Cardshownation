import { holdReasons } from '../domain/types'
import { parsePlanMetadata, parsePlanRoom } from './plan-metadata'
import type {
  BackgroundImage,
  CompositeRoom,
  Door,
  LayoutSettings,
  Point,
  Row,
  Section,
  TableObject,
  Vendor,
  VendorAssignment,
} from '@floorplanner/domain/types'
import type { DocumentSlice } from '@floorplanner/lib/persistence'

type UnknownRecord = Record<string, unknown>

export const MAX_BACKGROUND_IMAGE_DATA_BYTES = 4 * 1024 * 1024
const SAFE_BACKGROUND_IMAGE_DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,([a-z0-9+/]*={0,2})$/i

function asRecord(value: unknown, label: string): UnknownRecord {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`)
  }
  return value as UnknownRecord
}

function expectString(value: unknown, label: string): string {
  if (typeof value !== 'string') throw new Error(`${label} must be a string.`)
  return value
}

function expectNumber(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`)
  }
  return value
}

function expectBoolean(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${label} must be a boolean.`)
  return value
}

function expectNullableString(value: unknown, label: string): string | null {
  if (value === null) return null
  return expectString(value, label)
}

function expectBackgroundImageDataUrl(value: unknown, label: string): string {
  const dataUrl = expectString(value, label)
  // Browser-only saves intentionally detach image bytes into IndexedDB before
  // validating the remaining document, so an empty value is a valid placeholder.
  if (dataUrl === '') return dataUrl

  const match = SAFE_BACKGROUND_IMAGE_DATA_URL.exec(dataUrl)
  if (!match) {
    throw new Error(`${label} must be a PNG, JPEG, or WebP data URL.`)
  }

  const encoded = match[1]
  const padding = encoded.endsWith('==') ? 2 : encoded.endsWith('=') ? 1 : 0
  const decodedBytes = Math.floor(encoded.length * 3 / 4) - padding
  if (decodedBytes > MAX_BACKGROUND_IMAGE_DATA_BYTES) {
    throw new Error(`${label} is too large. Maximum: ${MAX_BACKGROUND_IMAGE_DATA_BYTES} bytes.`)
  }

  return dataUrl
}

function expectPoint(value: unknown, label: string): Point {
  const record = asRecord(value, label)
  return {
    x: expectNumber(record.x, `${label}.x`),
    y: expectNumber(record.y, `${label}.y`),
  }
}

function validateMap<T>(
  value: unknown,
  label: string,
  parse: (entry: unknown, entryLabel: string) => T,
): Record<string, T> {
  const record = asRecord(value, label)
  const next: Record<string, T> = {}
  for (const [key, entry] of Object.entries(record)) {
    next[key] = parse(entry, `${label}.${key}`)
  }
  return next
}

function parseTable(value: unknown, label: string): TableObject {
  const record = asRecord(value, label)
  const hold = holdReasons.find(reason => reason === record.hold)
  if (record.hold !== undefined && !hold) throw new Error('Invalid table hold.')
  return {
    ...(hold ? { hold } : {}),
    id: expectString(record.id, `${label}.id`) as TableObject['id'],
    roomId: expectString(record.roomId, `${label}.roomId`),
    tableNumber: expectNumber(record.tableNumber, `${label}.tableNumber`),
    displayId: expectString(record.displayId, `${label}.displayId`),
    x: expectNumber(record.x, `${label}.x`),
    y: expectNumber(record.y, `${label}.y`),
    width: expectNumber(record.width, `${label}.width`),
    height: expectNumber(record.height, `${label}.height`),
    rotation: expectNumber(record.rotation, `${label}.rotation`),
    shape: expectString(record.shape, `${label}.shape`) as TableObject['shape'],
    label: expectString(record.label, `${label}.label`),
    labelOverridden: expectBoolean(record.labelOverridden, `${label}.labelOverridden`),
    rowId: record.rowId === null ? null : expectString(record.rowId, `${label}.rowId`) as TableObject['rowId'],
    sectionId: record.sectionId === null ? null : expectString(record.sectionId, `${label}.sectionId`) as TableObject['sectionId'],
    order: expectNumber(record.order, `${label}.order`),
    premium: expectBoolean(record.premium, `${label}.premium`),
  }
}

function parseRow(value: unknown, label: string): Row {
  const record = asRecord(value, label)
  return {
    id: expectString(record.id, `${label}.id`) as Row['id'],
    sectionId: record.sectionId === null ? null : expectString(record.sectionId, `${label}.sectionId`) as Row['sectionId'],
    orientation: expectString(record.orientation, `${label}.orientation`) as Row['orientation'],
    tableCount: expectNumber(record.tableCount, `${label}.tableCount`),
    tableWidth: expectNumber(record.tableWidth, `${label}.tableWidth`),
    tableHeight: expectNumber(record.tableHeight, `${label}.tableHeight`),
    spacing: expectNumber(record.spacing, `${label}.spacing`),
    curveRadius: record.curveRadius === undefined ? undefined : expectNumber(record.curveRadius, `${label}.curveRadius`),
    curveCenterX: record.curveCenterX === undefined ? undefined : expectNumber(record.curveCenterX, `${label}.curveCenterX`),
    curveCenterY: record.curveCenterY === undefined ? undefined : expectNumber(record.curveCenterY, `${label}.curveCenterY`),
    curveMidAngle: record.curveMidAngle === undefined ? undefined : expectNumber(record.curveMidAngle, `${label}.curveMidAngle`),
    curveDirection: record.curveDirection === undefined ? undefined : expectString(record.curveDirection, `${label}.curveDirection`) as Row['curveDirection'],
    createdAt: expectString(record.createdAt, `${label}.createdAt`),
  }
}

function parseSection(value: unknown, label: string): Section {
  const record = asRecord(value, label)
  return {
    id: expectString(record.id, `${label}.id`) as Section['id'],
    name: expectString(record.name, `${label}.name`),
    color: expectString(record.color, `${label}.color`),
    order: expectNumber(record.order, `${label}.order`),
    ...(record.numberingDirection === undefined ? {} : { numberingDirection: parseNumberingDirection(record.numberingDirection, label) }),
    ...(record.numberingStartTableId === undefined ? {} : { numberingStartTableId: expectNullableString(record.numberingStartTableId, `${label}.numberingStartTableId`) as Section['numberingStartTableId'] }),
  }
}

function parseVendor(value: unknown, label: string): Vendor {
  const record = asRecord(value, label)
  if (record.orderFingerprint !== undefined && (typeof record.orderFingerprint !== 'string'
    || !/^[a-f0-9]{64}$/.test(record.orderFingerprint))) throw new Error('Invalid order fingerprint.')
  for (const key of ['registeredAt','checkedInAt'] as const) {
    if (record[key] != null && Math.abs(expectNumber(record[key], label + '.' + key)) > 8640000000000000)
      throw new Error('Invalid booking date.')
  }
  const day: Partial<Vendor> = {}
  if (record.planningStatus === 'returning' || record.planningStatus === 'new' || record.planningStatus === 'changed') day.planningStatus = record.planningStatus
  if (record.moveRequested !== undefined) day.moveRequested = expectBoolean(record.moveRequested, label + '.moveRequested')
  if (record.moveReason !== undefined) day.moveReason = expectString(record.moveReason, label + '.moveReason').slice(0, 300)
  if (record.lastMoveRequest !== undefined) day.lastMoveRequest = expectString(record.lastMoveRequest, label + '.lastMoveRequest').slice(0, 300)
  for (const key of ['premiumTables','checkedInAt','totalCents','depositCents','cashCents','casesOut','casesReturned'] as const) {
    if (record[key] == null) continue
    const n = expectNumber(record[key], label + '.' + key)
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid booking value.')
    day[key] = n
  }
  if (day.premiumTables !== undefined && (!day.premiumTables || day.premiumTables >= Number(record.tablesNeeded) || record.premium))
    throw new Error('Invalid split booking.')
  if ((day.depositCents??0)+(day.cashCents??0) > (day.totalCents??0))
    throw new Error('Payments exceed the booking total.')
  if ((day.casesOut ?? 0) > Number(record.cases)
    || (day.casesReturned ?? 0) > (day.casesOut ?? 0)) throw new Error('Check table or case totals.')
  if (record.locked !== undefined) day.locked = expectBoolean(record.locked, label + '.locked')
  if (record.attendance === 'arrived' || record.attendance === 'waiting' || record.attendance === 'no-show') day.attendance = record.attendance
  const others = record.additionalOrderFingerprints
  if (others !== undefined && (!record.orderFingerprint || !Array.isArray(others) || others.length > 4999
    || others.some(id => typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id))
    || new Set([record.orderFingerprint, ...others]).size !== others.length + 1)) throw new Error('Invalid additional orders.')
  return {
    ...day,
    ...(record.registeredAt == null ? {} : { registeredAt: expectNumber(record.registeredAt, label + '.registeredAt') }),
    ...(record.orderFingerprint ? { orderFingerprint: record.orderFingerprint } : {}),
    ...(Array.isArray(others) ? { additionalOrderFingerprints: others } : {}),
    id: expectString(record.id, `${label}.id`) as Vendor['id'],
    name: expectString(record.name, `${label}.name`),
    firstName: record.firstName === undefined ? undefined : expectNullableString(record.firstName, `${label}.firstName`),
    lastName: record.lastName === undefined ? undefined : expectNullableString(record.lastName, `${label}.lastName`),
    companyName: record.companyName === undefined ? undefined : expectNullableString(record.companyName, `${label}.companyName`),
    email: record.email === undefined ? undefined : expectNullableString(record.email, `${label}.email`),
    tablesNeeded: expectNumber(record.tablesNeeded, `${label}.tablesNeeded`),
    tableSize: record.tableSize === undefined ? undefined : expectNullableString(record.tableSize, `${label}.tableSize`),
    inventory: record.inventory === undefined ? undefined : expectNullableString(record.inventory, `${label}.inventory`),
    category: expectNullableString(record.category, `${label}.category`),
    paymentStatus: expectString(record.paymentStatus, `${label}.paymentStatus`) as Vendor['paymentStatus'],
    notes: expectNullableString(record.notes, `${label}.notes`),
    premium: expectBoolean(record.premium, `${label}.premium`),
    cases: expectNumber(record.cases, `${label}.cases`),
  }
}

function parseVendorAssignment(value: unknown, label: string): VendorAssignment {
  const record = asRecord(value, label)
  return {
    id: expectString(record.id, `${label}.id`) as VendorAssignment['id'],
    tableId: expectString(record.tableId, `${label}.tableId`) as VendorAssignment['tableId'],
    layoutId: expectString(record.layoutId, `${label}.layoutId`) as VendorAssignment['layoutId'],
    vendorId: expectString(record.vendorId, `${label}.vendorId`) as VendorAssignment['vendorId'],
    vendorName: expectString(record.vendorName, `${label}.vendorName`),
    vendorCategory: expectNullableString(record.vendorCategory, `${label}.vendorCategory`),
    colorOverride: expectNullableString(record.colorOverride, `${label}.colorOverride`),
    notes: expectNullableString(record.notes, `${label}.notes`),
    paymentStatus: expectString(record.paymentStatus, `${label}.paymentStatus`) as VendorAssignment['paymentStatus'],
    importSessionId: record.importSessionId === null ? null : expectString(record.importSessionId, `${label}.importSessionId`) as VendorAssignment['importSessionId'],
  }
}

function parseDoor(value: unknown, label: string): Door {
  const record = asRecord(value, label)
  return {
    id: expectString(record.id, `${label}.id`) as Door['id'],
    label: expectString(record.label, `${label}.label`),
    x: expectNumber(record.x, `${label}.x`),
    y: expectNumber(record.y, `${label}.y`),
    width: expectNumber(record.width, `${label}.width`),
    side: expectString(record.side, `${label}.side`) as Door['side'],
    kind: expectString(record.kind, `${label}.kind`) as Door['kind'],
  }
}

function parseBackgroundImage(value: unknown, label: string): BackgroundImage {
  const record = asRecord(value, label)
  let plan: BackgroundImage['plan']
  if (record.plan !== undefined) {
    const p = asRecord(record.plan, `${label}.plan`)
    const sourceWidth = expectNumber(p.sourceWidth, `${label}.plan.sourceWidth`), sourceHeight = expectNumber(p.sourceHeight, `${label}.plan.sourceHeight`)
    if (sourceWidth <= 0 || sourceHeight <= 0 || !Array.isArray(p.structures) || p.structures.length > 2000) throw new Error('Invalid building geometry.')
    plan = { ...parsePlanMetadata(p), sourceWidth, sourceHeight, calibrated: expectBoolean(p.calibrated, `${label}.plan.calibrated`), structures: p.structures.map((value, index) => {
      const item = asRecord(value, `${label}.plan.structures[${index}]`)
      if ((item.kind !== 'wall' && item.kind !== 'pillar') || (item.source !== 'auto' && item.source !== 'manual')) throw new Error('Invalid building structure kind.')
      const width = expectNumber(item.width, 'Structure width'), height = expectNumber(item.height, 'Structure height')
      if (width <= 0 || height <= 0) throw new Error('Structure dimensions must be positive.')
      if (item.shape !== undefined && item.shape !== 'rectangle' && item.shape !== 'ellipse') throw new Error('Invalid structure shape.')
      return { ...(item.shape ? { shape: item.shape as 'rectangle' | 'ellipse' } : {}), id: expectString(item.id, 'Structure id'), kind: item.kind, source: item.source, x: expectNumber(item.x, 'Structure x'), y: expectNumber(item.y, 'Structure y'), width, height, rotation: expectNumber(item.rotation, 'Structure rotation') }
    }) }
  }
  return {
    ...(plan ? { plan } : {}),
    id: expectString(record.id, `${label}.id`) as BackgroundImage['id'],
    name: expectString(record.name, `${label}.name`),
    dataUrl: expectBackgroundImageDataUrl(record.dataUrl, `${label}.dataUrl`),
    x: expectNumber(record.x, `${label}.x`),
    y: expectNumber(record.y, `${label}.y`),
    width: expectNumber(record.width, `${label}.width`),
    height: expectNumber(record.height, `${label}.height`),
    opacity: expectNumber(record.opacity, `${label}.opacity`),
    locked: expectBoolean(record.locked, `${label}.locked`),
    visible: expectBoolean(record.visible, `${label}.visible`),
    order: expectNumber(record.order, `${label}.order`),
  }
}

function parseRoom(value: unknown, label: string): CompositeRoom | null {
  if (value === null) return null
  const record = asRecord(value, label)
  const segmentsRaw = record.segments
  if (!Array.isArray(segmentsRaw)) throw new Error(`${label}.segments must be an array.`)
  const segments = segmentsRaw.map((segment, index) => {
    const entry = asRecord(segment, `${label}.segments[${index}]`)
    return {
      id: expectString(entry.id, `${label}.segments[${index}].id`) as CompositeRoom['segments'][number]['id'],
      x: expectNumber(entry.x, `${label}.segments[${index}].x`),
      y: expectNumber(entry.y, `${label}.segments[${index}].y`),
      width: expectNumber(entry.width, `${label}.segments[${index}].width`),
      height: expectNumber(entry.height, `${label}.segments[${index}].height`),
    }
  })

  const circlesRaw = record.circles
  const circles = circlesRaw === undefined
    ? undefined
    : Array.isArray(circlesRaw)
      ? circlesRaw.map((circle, index) => {
        const entry = asRecord(circle, `${label}.circles[${index}]`)
        return {
          id: expectString(entry.id, `${label}.circles[${index}].id`) as never,
          x: expectNumber(entry.x, `${label}.circles[${index}].x`),
          y: expectNumber(entry.y, `${label}.circles[${index}].y`),
          radiusX: expectNumber(entry.radiusX, `${label}.circles[${index}].radiusX`),
          radiusY: expectNumber(entry.radiusY, `${label}.circles[${index}].radiusY`),
        }
      })
      : (() => { throw new Error(`${label}.circles must be an array.`) })()

  const freehandVerticesRaw = record.freehandVertices
  const freehandVertices = freehandVerticesRaw === null
    ? null
    : Array.isArray(freehandVerticesRaw)
      ? freehandVerticesRaw.map((point, index) => expectPoint(point, `${label}.freehandVertices[${index}]`))
      : (() => { throw new Error(`${label}.freehandVertices must be null or an array.`) })()

  let roomLabels: Record<string, string> | undefined
  if (record.roomLabels !== undefined) {
    roomLabels = {}
    for (const [key, roomLabel] of Object.entries(asRecord(record.roomLabels, `${label}.roomLabels`))) {
      roomLabels[key] = expectString(roomLabel, `${label}.roomLabels.${key}`)
    }
  }

  return {
    importedPolygons: record.importedPolygons === undefined ? undefined : (Array.isArray(record.importedPolygons) && record.importedPolygons.length <= 2500 ? record.importedPolygons.map(value => { const p = asRecord(value, 'Imported room'); return { ...parsePlanRoom(p), sourceImageId: expectString(p.sourceImageId, 'Source image') } }) : (() => { throw new Error('Invalid imported rooms.') })()),
    segments,
    circles,
    freehandVertices,
    roomLabels,
  }
}

function parseNumberingDirection(value: unknown, label: string): NonNullable<LayoutSettings['numberingDirection']> {
  if (typeof value !== 'string' || !['ltr', 'rtl', 'ttb', 'btt', 'cw', 'ccw', 'perimeter-snake', 'snake'].includes(value)) {
    throw new Error(`${label}.numberingDirection is invalid.`)
  }
  return value as NonNullable<LayoutSettings['numberingDirection']>
}

function parseSettings(value: unknown, label: string): LayoutSettings {
  const record = asRecord(value, label)
  return {
    ...(record.numberingDirection === undefined ? {} : { numberingDirection: parseNumberingDirection(record.numberingDirection, label) }),
    ...(record.numberingLocked === undefined ? {} : { numberingLocked: expectBoolean(record.numberingLocked, `${label}.numberingLocked`) }),
    ...(record.numberingStartTableId === undefined ? {} : { numberingStartTableId: expectNullableString(record.numberingStartTableId, `${label}.numberingStartTableId`) as LayoutSettings['numberingStartTableId'] }),
    canvasWidth: expectNumber(record.canvasWidth, `${label}.canvasWidth`),
    canvasHeight: expectNumber(record.canvasHeight, `${label}.canvasHeight`),
    gridSize: expectNumber(record.gridSize, `${label}.gridSize`),
    snapToGrid: expectBoolean(record.snapToGrid, `${label}.snapToGrid`),
    snapToObjects: expectBoolean(record.snapToObjects, `${label}.snapToObjects`),
    minAisleWidth: expectNumber(record.minAisleWidth, `${label}.minAisleWidth`),
    doorClearance: expectNumber(record.doorClearance, `${label}.doorClearance`),
    wallThickness: expectNumber(record.wallThickness, `${label}.wallThickness`),
    wallSetback: expectNumber(record.wallSetback, `${label}.wallSetback`),
    showWallSetback: expectBoolean(record.showWallSetback, `${label}.showWallSetback`),
    vendorColorCoding: expectBoolean(record.vendorColorCoding, `${label}.vendorColorCoding`),
    roomLocked: expectBoolean(record.roomLocked, `${label}.roomLocked`),
    defaultTableWidth: expectNumber(record.defaultTableWidth, `${label}.defaultTableWidth`),
    defaultTableHeight: expectNumber(record.defaultTableHeight, `${label}.defaultTableHeight`),
    defaultTableShape: expectString(record.defaultTableShape, `${label}.defaultTableShape`) as LayoutSettings['defaultTableShape'],
    unitLabel: expectString(record.unitLabel, `${label}.unitLabel`),
    eventName: expectString(record.eventName, `${label}.eventName`),
    eventDate: expectString(record.eventDate, `${label}.eventDate`),
    upcomingShow1Date: expectString(record.upcomingShow1Date, `${label}.upcomingShow1Date`),
    upcomingShow1Location: expectString(record.upcomingShow1Location, `${label}.upcomingShow1Location`),
    upcomingShow2Date: expectString(record.upcomingShow2Date, `${label}.upcomingShow2Date`),
    upcomingShow2Location: expectString(record.upcomingShow2Location, `${label}.upcomingShow2Location`),
    upcomingShow3Date: expectString(record.upcomingShow3Date, `${label}.upcomingShow3Date`),
    upcomingShow3Location: expectString(record.upcomingShow3Location, `${label}.upcomingShow3Location`),
  }
}

export function validateDocumentSlice(value: unknown): DocumentSlice {
  const record = asRecord(value, 'Layout data')
  return {
    measurements: record.measurements === undefined ? {} : validateMap(record.measurements, 'Layout data.measurements', (value, label) => {
      const entry = asRecord(value, label)
      return { id: expectString(entry.id, label + '.id'), start: expectPoint(entry.start, label + '.start'), end: expectPoint(entry.end, label + '.end') }
    }),
    tables: validateMap(record.tables, 'Layout data.tables', parseTable),
    rows: validateMap(record.rows, 'Layout data.rows', parseRow),
    sections: validateMap(record.sections, 'Layout data.sections', parseSection),
    vendors: validateMap(record.vendors, 'Layout data.vendors', parseVendor),
    vendorAssignments: validateMap(record.vendorAssignments, 'Layout data.vendorAssignments', parseVendorAssignment),
    room: parseRoom(record.room, 'Layout data.room'),
    doors: validateMap(record.doors, 'Layout data.doors', parseDoor),
    settings: parseSettings(record.settings, 'Layout data.settings'),
    backgroundImages: validateMap(record.backgroundImages, 'Layout data.backgroundImages', parseBackgroundImage),
  }
}
