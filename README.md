# ron1n Metadata

Un solo addon al posto di tanti: unisce i cataloghi degli addon che hai su
[Nuvio](https://nuvio.tv), toglie i doppioni e dà schede complete in italiano.
Usa il protocollo degli addon Stremio. Fa parte di
[ron1n](https://github.com/1r0n51uv/ron1n).

- **Righe unite**: «Popolari» di tre addon diventa una riga sola, e i titoli
  che piacono a tutti e tre salgono.
- **Niente lingue che non guardi**: scegli quali nascondere.
- **Schede complete**: stagioni, episodi, immagini e testi da TMDB in italiano,
  completati dagli altri addon.
- **Un profilo a persona**: ognuno col suo account Nuvio, le sue righe e il suo
  indirizzo.
- **Si regola dal telefono**: righe, ordine, nomi e addon da usare.

Non dà fonti video né sottotitoli.

## Come si usa

1. Apri la paginetta e collega Nuvio col codice.
2. Aggiungi su Nuvio l'indirizzo che ti mostra.
3. Su Nuvio spegni gli altri addon di cataloghi: vengono letti lo stesso.
   Lascia accesi quelli di fonti e sottotitoli.

## Avvio

```sh
cp .env.example .env   # poi compila le chiavi
docker run -d --env-file .env -p 127.0.0.1:8080:8080 -v metadata:/data ghcr.io/1r0n51uv/ron1n-metadata:main
```

La paginetta non ha login: non esporla a internet senza una protezione davanti.
Può essere pubblico solo il percorso `/a/`, che richiede il segreto.

## Sviluppo

Serve Node 22. Nessuna dipendenza a runtime.

```sh
npm ci
npm run check
```

Le specifiche sono in [`docs/specs/`](docs/specs/README.md).

Dati e immagini di [TMDB](https://www.themoviedb.org). Questo prodotto usa le
API di TMDB ma non è approvato né certificato da TMDB.
