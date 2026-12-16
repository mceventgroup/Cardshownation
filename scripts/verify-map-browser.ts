import {chromium,expect} from '@playwright/test'
import {USER_COOKIE_NAME,createUserSessionToken} from '@/lib/user-session'

export async function runBrowser(token:string,vendor:{id:string},guest:{id:string}) {
  const url=process.env.NEXT_PUBLIC_APP_URL!
  if(new URL(url).hostname!=='127.0.0.1')throw new Error('Only run on the local fixture server')
  const browser=await chromium.launch({channel:'chrome'})
  try {
    for(const user of [vendor,guest,null]){
      const page=await browser.newPage({viewport:{width:390,height:840}})
      await page.route('**/*',r=>r.request().url().startsWith(url+'/')?r.continue():r.abort())
      if(user)await page.context().addCookies([{name:USER_COOKIE_NAME,url,value:await createUserSessionToken(user.id,1,process.env.USER_SESSION_SECRET!)}])
      const response=await page.goto(url+'/floor-map/'+token)
      expect(response?.status()).toBe(200)
      expect(await response!.text()).not.toMatch(/CONFIDENTIAL|@example\.org/i)
      const consent=page.getByRole('button',{name:'Essential only'})
      if(await consent.isVisible())await consent.click()
      const button=(name:string)=>page.getByRole('button',{name,exact:true})
      if(user===vendor){
        await button('Update my inventory').click()
        await page.getByLabel('Players',{exact:true}).fill('Bobby Witt Jr.')
        await button('Update & confirm inventory').click()
        await expect(page.getByText('Inventory confirmed and published.')).toBeVisible()
        await expect(page.getByText('Bobby Witt Jr.',{exact:true})).toBeVisible()
      }else{
        const search=page.getByLabel('Find vendor or table')
        await search.fill('pokemon witt')
        await page.getByRole('button',{name:/River Cards/}).click()
        await expect(page.getByText('Pikachu',{exact:true})).toBeVisible()
        if(user){
          await expect(button('Sold out')).toHaveAttribute('aria-pressed','true')
          await button('Matched').click()
          await expect(button('Matched')).toHaveAttribute('aria-pressed','true')
          await expect(page.getByText(/Collector badges.*1 booth/)).toBeVisible()
        }else{
          await expect(button('Matched')).toHaveCount(0)
          await expect(button('Update my inventory')).toHaveCount(0)
          await button('Vendors buying').click()
          await search.fill('Royals')
          await expect(page.getByRole('button',{name:/River Cards/})).toBeVisible()
          await search.fill('Witt')
          await expect(page.getByRole('button',{name:/River Cards/})).toHaveCount(0)
        }
      }
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true)
      await page.close()
    }
    console.log('Mobile browser passed vendor editing, visitor search, feedback, progress and public access.')
  } finally {await browser.close()}
}
