export type MediaType = 'movie' | 'series'

export const MEDIA_TYPES: MediaType[] = ['movie', 'series']

/** Un catalogo dichiarato dal manifest di un addon che può diventare (parte di) una riga. */
export interface SourceCatalog {
  type: MediaType
  id: string
  name: string
  /** L'addon accetta `skip`, quindi si può chiedere la pagina dopo. */
  skip: boolean
  /** Parametri obbligatori con la prima opzione del manifest, es. `genre=2026`. */
  defaultExtra: string
  /** Il tipo da chiedere all'addon, se il catalogo mescola film e serie sotto un tipo suo. */
  mixedType?: string
  /** Una riga a sé, che non si unisce alle altre per argomento; `on` se parte accesa. */
  row?: { on: boolean }
  /** La famiglia di cui fa parte, che si accende tutta insieme. */
  group?: GroupId
}

export type GroupId = 'guardati' | 'temi'

export interface AddonManifest {
  id: string
  name: string
  catalogs: SourceCatalog[]
  /** I tipi per cui l'addon dà schede; vuoto se non ne dà. */
  metaTypes: MediaType[]
  /** Le risorse dichiarate, es. `stream`; assente nei manifest salvati da versioni precedenti. */
  resources?: string[]
}

/** Un addon letto da Nuvio. `base` può contenere chiavi: non esce mai dal server. */
export interface Addon {
  key: string
  base: string
  name: string
  host: string
  enabledOnNuvio: boolean
  manifest?: AddonManifest
  error?: string
}

/** Che cosa dà un addon: decide in quale sezione della paginetta sta. */
export type AddonKind = 'cataloghi' | 'fonti' | 'sottotitoli' | 'altro'

/** Un titolo come arriva dal catalogo di un addon. */
export interface RawItem {
  id: string
  type: MediaType
  name: string
  poster?: string
  background?: string
  logo?: string
  description?: string
  releaseInfo?: string
}

/** Un titolo di una riga pronta. `lang` è la lingua originale, se TMDB conosce il titolo. */
export interface RowItem extends RawItem {
  genres?: string[]
  /** Il voto di TMDB. */
  rating?: string
  lang?: string
  tmdbId?: number
}

export interface RowSource {
  key: string
  on: boolean
}

/** Una riga: uno o più cataloghi uniti. `id` è unico per tipo e non cambia mai. */
export interface Row {
  type: MediaType
  id: string
  name: string
  on: boolean
  sources: RowSource[]
  /** Il gruppo, es. `addon|guardati`: vedi `groupKey`. */
  group?: string
  /** L'ultimo nome preso dall'addon: finché è quello della riga, la riga segue i cambi di nome. */
  given?: string
}
