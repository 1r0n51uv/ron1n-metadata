import { describe, expect, it } from 'vitest'
import { pickLogo, pickName, pickOverview } from './tmdb.js'

const translations = (en: string) => ({
  translations: { translations: [{ iso_639_1: 'en', data: { name: en, overview: 'Plot' } }] },
})

describe('pickName', () => {
  it('usa l’inglese quando il titolo è in un altro alfabeto', () => {
    expect(pickName({ name: '런닝맨', ...translations('Running Man') })).toBe('Running Man')
  })

  it('lascia i titoli leggibili, anche con segni e accenti', () => {
    for (const name of ['Eşref Tek', 'Mamma, ho perso l’aereo', '12 12 12', 'WALL·E'])
      expect(pickName({ name, ...translations('No') })).toBe(name)
  })
})

it('preferisce il logo italiano e scarta gli SVG', () => {
  const logos = [
    { file_path: '/en.png', iso_639_1: 'en' },
    { file_path: '/it.svg', iso_639_1: 'it' },
    { file_path: '/it.png', iso_639_1: 'it' },
  ]
  expect(pickLogo({ images: { logos } })).toMatch(/\/it\.png$/)
  expect(pickLogo({ images: { logos: logos.slice(0, 2) } })).toMatch(/\/en\.png$/)
  expect(pickLogo({})).toBeUndefined()
})

it('senza trama italiana usa quella inglese', () => {
  expect(pickOverview({ overview: '', ...translations('X') })).toBe('Plot')
})
