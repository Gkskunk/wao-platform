import { test, expect } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

test('guest Radio is readable on a phone and keyboard accessible without intake', async ({page})=>{
  await page.setViewportSize({width:360,height:760})
  await page.goto('/#/radio/cinema')
  const library = page.locator('[data-entity="radio-library"]')
  await expect(library).toContainText('Audio and release: HELD')
  await expect(library.locator('form,input,audio,video,iframe')).toHaveCount(0)
  const research = library.locator('summary').filter({hasText:'Research'})
  await research.focus()
  await page.keyboard.press('Enter')
  await expect(library.getByText(/Never follow decoded content/)).toBeVisible()
  expect(await library.evaluate(el=>el.scrollWidth<=el.clientWidth && el.getBoundingClientRect().right<=innerWidth)).toBe(true)
  const result = await new AxeBuilder({page}).include('.cinema').analyze()
  expect(result.violations.filter(v=>['serious','critical'].includes(v.impact ?? ''))).toEqual([])
})
