import test from 'node:test'
import assert from 'node:assert/strict'
import { csvImportModule as csv } from './csv-import.impl'
import { additionalOrders, combineOrders, detectSource, convertOrders, fingerprintOrders, previewSource, sheetToCsv } from './vendor-converter'

function prepare(text: string, product: string, event = '') {
  const source = csv.parseCSV(text)
  assert.deepEqual(source.parseErrors,[])
  const { provider, mapping, shopify } = detectSource(source.headers)
  const lines = convertOrders(source, mapping, { event, products:new Set([product]), inherit:shopify, oneEach:false, size:'8ft' })
  return { provider, lines, ...previewSource(lines) }
}

test('Woo order exports prefer Item Name over Item # and hold refunded orders', () => {
  const {lines,parsed} = prepare(
    'Order Number,Order Status,Company (Billing),Order Refund Amount,SKU,Item #,Item Name,Quantity (- Refund)\n' +
    '41,Completed,Alpha,0,S1,1,Premium Table,3\n42,Completed,Beta,10,S1,1,Premium Table,1\n43,Completed,Gamma,0,S2,1,Display Case Rental,4',
    'Premium Table')
  assert.equal(lines.length,2)
  assert.equal(lines[1].blocked,'Refund recorded')
  assert.equal(parsed.rowCount,1)
  assert.equal(parsed.rows[0].Category,'Premium')
  assert.equal(parsed.rows[0].Quantity,'3')
})

test('additional purchases require review and both order IDs are protected after saving', async () => {
  const { useEditorStore } = await import('../store/index')
  const { extractDocumentSlice, parseFilePayload } = await import('../lib/persistence')
  const get = useEditorStore.getState
  useEditorStore.setState(useEditorStore.getInitialState(),true)
  const header = 'Order Number,Company (Billing),Email (Billing),Item Name,Quantity (- Refund),Table Tier\n'
  async function stage(text: string) {
    const {provider,lines} = prepare(header+text,'Table')
    const ready = await fingerprintOrders(lines,provider)
    const {parsed,mapping} = previewSource(ready)
    get().startImportSession(parsed,mapping)
    return {ready,options:additionalOrders(ready,get().importSession!.rows,Object.values(get().vendors))}
  }
  const one = 'private-one,Alpha,a@example.com,Table,1,Premium\n'
  const four = 'private-four,Alpha,a@example.com,Table,4,Premium'
  for (const other of [one,four.replace('Premium','Standard'),four.replace('a@','other@'),four.replace('Alpha','Other')]) {
    assert.equal((await stage(one+other)).options.length,0)
  }
  const {ready,options} = await stage(one+four)
  assert.equal(options.length,1)
  assert.equal(get().importSession!.rows[1].status,'skipped')
  const combined = combineOrders(ready,options[0].original,options[0].extra)
  const {parsed,mapping} = previewSource(combined)
  get().startImportSession(parsed,mapping)
  assert.equal(get().applyImport(),true)
  const backup = JSON.stringify({version:1,data:extractDocumentSlice(get())})
  assert.doesNotMatch(backup,/private-one|private-four/)
  get().undo()
  assert.equal(Object.keys(get().vendors).length,0)
  get().redo()
  useEditorStore.setState(parseFilePayload(backup))
  const roster = Object.values(get().vendors)
  assert.equal(roster.length,1)
  assert.equal(roster[0].tablesNeeded,5)
  assert.equal(roster[0].premium,true)
  assert.equal((await stage(one+four)).options.length,0)
  assert.equal(get().applyImport(),false)
  await stage(four.replace('Alpha,a@','Changed,b@'))
  assert.match(get().importSession!.rows[0].conflict!.message,/Order matches/)
  assert.equal(get().applyImport(),false)
})

test('Square line items exclude cases, balances, other shows, and keep deposits partial', () => {
  const { provider,lines,parsed } = prepare(
    'Transaction ID,Customer Name,Customer Email,Item,Qty,Variation,Show,Payment Status\n' +
    'A,Avery Lee,a@example.com,Premium table deposit,2,8ft,Wichita,paid\n' +
    'A,Avery Lee,a@example.com,Case,3,8ft,Wichita,paid\n' +
    'B,Bob,b@example.com,Balance,1,8ft,Wichita,paid\n' +
    'C,Alice,c@example.com,Premium table deposit,4,8ft,Topeka,paid','Premium table deposit','Wichita')
  assert.equal(provider,'Square')
  assert.equal(lines.length,1)
  assert.equal(parsed.rows[0].Category,'Premium')
  assert.equal(parsed.rows[0].Quantity,'2')
  assert.equal(parsed.rows[0]['Payment Status'],'partial')
  assert.equal(parsed.rows[0]['First Name'],'Avery Lee')
  assert.equal('Transaction ID' in parsed.rows[0],false)
})

test('Woo billing fields, cancelled orders and status separate from payment', () => {
  const {provider,parsed,lines} = prepare(
    'order_number,billing_first_name,billing_last_name,billing_company,billing_email,item_name,item_quantity,status,table_type\n' +
    '401,Avery,Lee,Plains,a@example.com,Table,2,processing,Standard\n' +
    '402,Jamie,Lee,North,b@example.com,Table,2,cancelled,Premium','Table')
  assert.equal(provider,'WooCommerce / billing')
  assert.equal(lines[1].excluded,true)
  assert.equal(parsed.rowCount,1)
  assert.equal(parsed.rows[0].Company,'Plains')
  assert.equal(parsed.rows[0].Quantity,'2')
  assert.equal(parsed.rows[0]['Payment Status'],'unknown')
})

test('Shopify joins on matching IDs only and blocks refunds on another line of that order', () => {
  const {lines,parsed} = prepare(
    'Name,Email,Financial Status,Billing Name,Billing Company,Lineitem name,Lineitem quantity,Cancelled at,Refunded Amount\n' +
    '#85,a@example.com,partially_paid,Avery Lee,Plains,Cases,1,,0\n' +
    '#85,,,,,Table,2,,\n#86,b@example.com,paid,Jamie,North,Table,1,,\n#86,,,,,Cases,1,,8.00\n#87,,,,,Table,1,,','Table')
  assert.equal(parsed.rows[0].Company,'Plains')
  assert.equal(parsed.rows[0]['First Name'],'Avery Lee')
  assert.equal(parsed.rows[0]['Payment Status'],'partial')
  assert.equal(lines[1].excluded,true)
  assert.equal(lines[2].data.vendorName,'')
  assert.equal(lines[2].data.email,'')
})

test('Product is a filter only. Item quantity and explicit tier override general store columns', () => {
  const {parsed} = prepare('Company,Quantity,Category,Product,Item Qty,Table Tier,Variation,Payment State\nX,9,TCG,Reservation,2,Premium,Deposit,paid','Reservation')
  assert.equal(parsed.rows[0].Quantity,'2')
  assert.equal(parsed.rows[0].Category,'Premium')
  assert.equal(parsed.rows[0].Inventory,'')
  assert.equal(parsed.rows[0]['Payment Status'],'partial')
})

test('variation and conflicting product tiers, invalid flags and non-table products', () => {
  const {parsed} = prepare('Company,Qty,Item,Variation,Premium\nX,1,Table,Premium,\nY,1,Table,Premium,no\nZ,1,Table,,maybe','Table')
  assert.deepEqual(parsed.rows.map(row=>row.Category),['Premium','Check tier','Check tier'])
  assert.equal(prepare('Company,Qty,Item\nA,1,Case rental','Case rental').parsed.rowCount,0)
})

test('Excel rows preserve commas, quoted names, blank cells and date-only event values', () => {
  const text = sheetToCsv([['Company','Quantity','Event'],['A, "Cards"',2,new Date('2027-01-23T00:00:00Z')],['B',1]])
  const parsed = csv.parseCSV(text)
  assert.equal(parsed.rows[0].Company,'A, "Cards"')
  assert.equal(parsed.rows[0].Event,'2027-01-23')
  assert.equal(parsed.rows[1].Event,'')
})

test('a changed store contact cannot replay an order after reopening the show', async () => {
  const { useEditorStore } = await import('../store/index')
  const { extractDocumentSlice, parseFilePayload } = await import('../lib/persistence')
  const get = useEditorStore.getState
  useEditorStore.setState(useEditorStore.getInitialState(),true)
  async function stage(name: string) {
    const {lines,provider} = prepare('Order ID,Item,Company,Email,Qty\nPrivate-88,Table,'+name+','+name+'@example.com,2','Table')
    const {parsed,mapping} = previewSource(await fingerprintOrders(lines,provider))
    get().startImportSession(parsed,mapping)
  }
  await stage('First')
  assert.equal(get().applyImport(),true)
  const backup = JSON.stringify({version:1,data:extractDocumentSlice(get())})
  assert.ok(!backup.includes('Private-88'))
  useEditorStore.setState(parseFilePayload(backup))
  await stage('Changed')
  assert.match(get().importSession!.rows[0].conflict!.message,/Order matches/)
  assert.equal(get().applyImport(),false)
  assert.equal(Object.keys(get().vendors).length,1)
})

test('vendor template fields round-trip and an extra quantity does not get mistaken for a table label', () => {
  const source = csv.parseCSV('First Name,Last Name,Company,Email,Quantity,Category,Table Size,Inventory,Notes,Payment Status\nA,Lee,City Cards,a@example.com,2,Premium,8ft,TCG,Checked,paid')
  const {mapping} = detectSource(source.headers)
  assert.equal(mapping.vendorName,'First Name')
  assert.equal(mapping.companyName,'Company')
  assert.equal(mapping.quantity,'Quantity')
  assert.equal(mapping.tableNumber,null)
  assert.equal(mapping.notes,'Notes')
  assert.equal(mapping.product,null)
})
