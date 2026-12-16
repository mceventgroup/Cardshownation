import Papa from 'papaparse'

type Item = {
  id:number
  product_id:number
  variation_id?:number
  quantity:number
  name:string
  meta_data?:Array<{key:string;value:unknown}>
}
type Order = {
  id:number
  number:string
  date_created:string
  status:string
  date_paid?:string|null
  billing:{first_name:string;last_name:string;company:string;email:string}
  refunds:unknown[]
  line_items:Item[]
}
type Credentials={key:string;secret:string}

export function productIds(raw:unknown) {
  if(typeof raw!=='string'||raw.length>200)return []
  const parts=raw.trim().split(/[,\s]+/)
  if(parts.length>10||!parts.every(p=>/^[1-9]\d{0,9}$/.test(p)))return []
  return [...new Set(parts.map(Number))]
}

// Pull only selected products. A Woo order may occur on multiple product pages.
// Never forward the source order, unrelated items, private metadata or API errors.
export async function registrations(ids:number[],credentials:Credentials,request=fetch) {
  const auth=Buffer.from(credentials.key+':'+credentials.secret).toString('base64')
  const seen=new Set<string>()
  const rows:Record<string,string|number>[]=[]
  const signal=AbortSignal.timeout(25000)
  let pages=0
  for(const id of ids) {
    let total=1
    for(let page=1;page<=total;page++) {
      if(++pages>50)throw new Error('Too many order pages')
      const url=new URL('https://kansascardshow.com/wp-json/wc/v3/orders')
      url.search=new URLSearchParams({product:String(id),per_page:'100',page:String(page),orderby:'id',order:'asc',
        _fields:'id,number,date_created,status,date_paid,billing,refunds,line_items'}).toString()
      const response=await request(url,{method:'GET',signal,cache:'no-store',redirect:'error',headers:{Authorization:'Basic '+auth}})
      if (!response.ok) throw new Error('Order request failed')
      const orders:Order[]=await response.json()
      const count=response.headers.get('x-wp-totalpages')
      if(!Array.isArray(orders) || !count || !/^\d+$/.test(count) || Number(count)>50)throw new Error('Cannot verify pagination')
      if(page>1 && Number(count)!==total)throw new Error('Order pages changed')
      total=Number(count)
      for(const order of orders) {
        if(!Number.isSafeInteger(order.id)||!Array.isArray(order.refunds)||!order.status)throw new Error('Incomplete order')
        for(const item of order.line_items) {
          if(!ids.includes(item.product_id)&&!ids.includes(item.variation_id??0))continue
          if (!Number.isSafeInteger(item.id)||!Number.isSafeInteger(item.quantity)||!item.name)throw new Error('Incomplete order item')
          const key=order.id+'-'+item.id
          if(seen.has(key))continue
          seen.add(key)
          const variation=(item.meta_data??[]).filter(m=>/^(?:pa[_-])?(?:table[_ -]?(?:type|tier|size|option)|tier|premium|payment[_ -]?(?:option|type))$/i.test(m.key)
            && typeof m.value==='string').map(m=>/^(?:pa[_-])?premium$/i.test(m.key)
              ? /^(yes|1|true)$/i.test(String(m.value))?'Premium':/^(no|0|false)$/i.test(String(m.value))?'Standard':''
              :String(m.value)).join(' ')
          const ambiguousVariant=item.variation_id && !/\b(?:regular|standard|premium)\b/i.test(item.name+' '+variation)
          const {first_name,last_name,company,email}=order.billing
          const payment=order.date_paid ? 'paid' : /^(pending|on-hold)$/.test(order.status)?'unpaid':'unknown'
          rows.push({'Order Number':order.number||order.id,'Order Date':order.date_created,'Order Status':order.status,
            'Billing First Name':first_name,'Billing Last Name':last_name,'Billing Company':company,'Billing Email':email,
            'Item Name':item.name,'Item Quantity':item.quantity,Variation:variation,'Table Tier':ambiguousVariant?'Check tier':'','Payment Status':payment,
            'Refund Amount':order.refunds.length?'Review refund':'0'})
          if(rows.length>5000) throw new Error('Too many rows')
        }
      }
    }
  }
  const csv=Papa.unparse(rows)
  if(Buffer.byteLength(csv)>10485760)throw new Error('Too much data')
  return {csv,count:rows.length}
}
