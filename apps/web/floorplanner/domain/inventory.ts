export type ShowDates = {start:string;end:string}
export function showDates(start:unknown,end:unknown):ShowDates|null {
  function valid(s:unknown):s is string {
    return typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
      Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s
  }
  if(!valid(start)||!valid(end)||end<start||Date.parse(end)-Date.parse(start)>6*86400000) return null
  return {start,end}
}
export function showDay(at=new Date()) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(at)
}

export const fields = {
  games:['Sports & games','Baseball, Pokémon, One Piece'],
  players:['Players','Patrick Mahomes, Bobby Witt Jr.'],
  pokemon:['Pokémon','Pikachu, Gengar'],
  sets:['Sets','Pokémon 151, Prismatic Evolutions'],
  cards:['Specific cards for sale','2023 Pokémon 151 Charizard ex #199 PSA 10'],
  wants:['Buying or trading for','Looking for raw vintage Royals cards'],
}
export type Field=keyof typeof fields
export const keys=Object.keys(fields) as Field[]
export type Details=Record<Field,string>
export const fieldLimit=(key:Field)=>key==='cards'||key==='wants'?600:160

// Allowlist fields on both writes and reads. No planner notes or imported contact details.
export function parseDetails(value:unknown):Details|null {
  if(!value||typeof value!=='object'||Array.isArray(value)) return null
  const result={} as Details
  for(const key of keys) {
    const raw=(value as Record<string,unknown>)[key]??''
    if(typeof raw!=='string'||raw.length>fieldLimit(key)||/@|https?:\/\/|www\.|(?:\d[ .()-]*){10,}/i.test(raw)) return null
    result[key]=raw.trim()
  }
  return keys.some(k=>k!=='wants' && /[\p{L}\p{N}]/u.test(result[k]))?result:null
}
export function matches(details:Details|null|undefined,query:string,buying:boolean) {
  if(!details) return false
  const text=buying?details.wants:keys.filter(k=>k!=='wants').map(k=>details[k]).join(' ')
  const clean=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  const haystack=clean(text)
  return !!text.trim() && clean(query).trim().split(/\s+/).every(t=>haystack.includes(t))
}

export const answers={yes:'Matched',partial:'Some matched',no:'Didn’t match',sold:'Sold out'}
export type Verdict=keyof typeof answers
export const isVerdict=(v:unknown):v is Verdict=>typeof v==='string' && Object.hasOwn(answers,v)
export type Counts=Record<Verdict,number>
export function vendorBadges(details:Details,confirmed:string,today:string,dates:ShowDates,counts:Counts) {
  const badges=['Show Ready']
  if(details.cards) badges.push('Card Spotlight')
  if(confirmed===today && today>=dates.start && today<=dates.end) badges.push('Confirmed Today')
  const rated=counts.yes+counts.partial+counts.no
  if(rated>=5 && counts.yes/rated>=0.8) badges.push('Collector Confirmed')
  return badges
}
export const milestones=[[1,'First Stop'],[3,'Aisle Explorer'],[5,'Show Scout']] as const
export type ListingView={
  version:string
  details:Details|null
  confirmed:string|null
  badges:string[]
  counts?:Counts
  response?:Verdict
  editable:boolean
}
export type ShowInventory={
  token:string
  dates:ShowDates
  today:string
  signedIn:boolean
  staff:boolean
  listings:Record<string,ListingView>
}
