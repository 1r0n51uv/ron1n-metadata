# Specifiche di ron1n-metadata

Un addon per Nuvio (protocollo Stremio) che unisce i cataloghi degli addon
già configurati sull'account e dà schede complete in italiano. Gira sul mini
PC e si regola da una paginetta sul telefono.

Il flusso (specifica → issue → PR → deploy) è descritto in
https://github.com/1r0n51uv/ron1n/blob/main/docs/flusso-sviluppo.md.

## Moduli

| Modulo | File                 | Prefisso ID | Label       |
| ------ | -------------------- | ----------- | ----------- |
| Addon  | [addon.md](addon.md) | `META`      | `mod:addon` |

## Stati dei requisiti

`proposto` → `pianificato (#issue)` → `in corso (#issue)` → `fatto (#PR)`,
oppure `rimosso`. Gli ID non si riusano.
