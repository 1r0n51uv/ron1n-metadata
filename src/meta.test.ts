import { describe, expect, it } from 'vitest'
import { certification, fillEpisodes } from './meta.js'

const poor = () => [
  { season: 1, episode: 1, title: 'Episodio 1' },
  { season: 1, episode: 2, title: 'Il ritorno', overview: 'Trama' },
]

describe('fillEpisodes', () => {
  it('completa solo quello che manca', () => {
    const episodes = poor()
    fillEpisodes(episodes, [
      {
        videos: [
          { season: 1, episode: 1, title: 'Pilot', overview: 'Plot', thumbnail: 'https://a.it/1.jpg' },
          { season: 1, number: 2, name: 'The return', thumbnail: 'https://a.it/2.jpg' },
        ],
      },
    ])
    expect(episodes).toEqual([
      { season: 1, episode: 1, title: 'Pilot', overview: 'Plot', thumbnail: 'https://a.it/1.jpg' },
      { season: 1, episode: 2, title: 'Il ritorno', overview: 'Trama', thumbnail: 'https://a.it/2.jpg' },
    ])
  })

  it('non copia da una stagione divisa in un altro modo', () => {
    const episodes = poor()
    fillEpisodes(episodes, [{ videos: [{ season: 1, episode: 1, title: 'Altro', overview: 'X' }] }])
    expect(episodes).toEqual(poor())
  })
})

it('l’età consigliata è quella italiana, poi quella americana', () => {
  const results = [
    { iso_3166_1: 'US', rating: 'TV-14' },
    { iso_3166_1: 'IT', rating: 'T' },
  ]
  expect(certification({ content_ratings: { results } }, 'series')).toBe('T')
  expect(certification({ content_ratings: { results: results.slice(0, 1) } }, 'series')).toBe('TV-14')
})
