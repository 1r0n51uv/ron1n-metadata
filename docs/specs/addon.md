# Addon

Prefisso ID: `META` · Label: `mod:addon`

Prende il posto degli altri addon per cataloghi, ricerca e schede. Fonti
video e sottotitoli non passano da qui: li danno gli addon di prima,
direttamente alla TV, così i video partono anche a mini PC spento.

## Requisiti

### META-001 · Addon dall'account Nuvio

Stato: in corso

Accettazione:

- [ ] L'account si collega dalla paginetta con un codice da confermare su
      nuvio.tv, come la TV. Non si scrive mai sull'account.
- [ ] Si leggono tutti gli addon del profilo, anche quelli spenti, ogni 30
      minuti. Uno nuovo compare da solo.
- [ ] Dalla paginetta si sceglie quali usare.
- [ ] Un addon che non risponde o rifiuta l'accesso mostra il motivo, e resta
      l'ultima copia dei suoi cataloghi.
- [ ] L'addon non legge sé stesso.

### META-002 · Righe unite

Stato: in corso

Accettazione:

- [ ] I cataloghi con lo stesso argomento (tendenza, popolari, Netflix…)
      diventano una riga sola. I titoli presenti in più addon salgono.
- [ ] Un titolo compare una volta per riga, anche se gli addon lo chiamano con
      id diversi.
- [ ] Un catalogo che non si riconosce diventa una riga spenta.
- [ ] Le righe si accendono, si spostano, si rinominano e si uniscono dalla
      paginetta. L'indirizzo dell'addon non cambia.
- [ ] Le scelte restano se un addon viene riconfigurato e cambia indirizzo.
- [ ] Le righe si aggiornano ogni 3 ore in sottofondo; se un addon cade vale
      l'ultima copia.
- [ ] Senza rete, come subito dopo un riavvio, si riprova dopo un minuto e poi
      sempre più di rado, senza aspettare il giro dopo.

### META-003 · Lingue nascoste

Stato: in corso

Accettazione:

- [ ] I titoli girati nelle lingue scelte non compaiono nelle righe, con
      effetto subito. All'inizio: cinese e lingue dell'India.
- [ ] La ricerca li trova comunque.

### META-004 · Schede complete

Stato: in corso

Accettazione:

- [ ] Titolo, trama, stagioni ed episodi in italiano da TMDB; dove manca, in
      inglese, poi dagli altri addon e da Cinemeta.
- [ ] Locandina, sfondo, logo e locandine delle stagioni sono sempre quelli di
      TMDB; se non ci sono, quelli degli addon.
- [ ] Un titolo in un alfabeto non latino e senza traduzione ha il nome
      inglese.
- [ ] Una scheda con stagioni mancanti non si salva.
- [ ] Le schede dei titoli nelle righe si preparano in anticipo, dopo ogni
      aggiornamento delle righe.
- [ ] Se TMDB non conosce il titolo si usa la scheda di un addon.

### META-010 · Consigli di Recommendr

Stato: fatto (#11)

Recommendr dà cataloghi di un tipo suo, `recommendr`, che mescolano film e
serie.

Accettazione:

- [x] Ogni catalogo di Recommendr diventa due righe, una di film e una di
      serie, che non si uniscono alle altre per argomento.
- [x] All'inizio è accesa solo «Per te»; le altre si accendono dalla paginetta.
- [x] I titoli che non dicono se sono film o serie si saltano.

### META-011 · Gruppi di cataloghi

Stato: pianificato (#12)

Un addon di consigli dà decine di cataloghi della stessa famiglia, come
«Perché hai guardato …», che cambiano con quello che si guarda. Accenderli uno
alla volta non ha senso: si accende la famiglia, e il resto viene da solo.

Accettazione:

- [ ] I cataloghi «Perché hai guardato …» di un addon formano un gruppo. Gli
      altri consigli di Recommendr, tranne «Per te», formano il gruppo «Temi».
- [ ] Nella sezione «Righe» un gruppo è una voce sola, con un interruttore che
      accende o spegne tutte le sue righe, film e serie. Aprendola si vedono le
      righe, che si regolano ancora una per una.
- [ ] Con il gruppo acceso, un catalogo che l'addon aggiunge compare da solo
      accanto agli altri del gruppo. Con il gruppo spento resta spento.
- [ ] Una riga spenta a mano resta spenta, finché non si tocca di nuovo
      l'interruttore del gruppo.
- [ ] Un catalogo tolto dall'addon sparisce dal gruppo. Se l'addon non risponde
      le righe restano.
- [ ] Se l'addon cambia nome a un catalogo del gruppo, la riga prende il nome
      nuovo e si ricostruisce. Un nome scelto a mano non cambia.
- [ ] Tutto questo succede quando si rileggono gli addon, ogni 30 minuti, senza
      premere «Aggiorna».
- [ ] Recommendr dà lo stesso consiglio in versione mista e di soli film o sole
      serie: nel gruppo entra solo la seconda, se c'è. L'altra resta tra le
      righe spente.
- [ ] Il gruppo si sposta tutto insieme nell'ordine delle righe.
- [ ] All'inizio i gruppi sono spenti, e le righe già accese restano accese.

### META-009 · Profili

Stato: in corso · Decisioni del proprietario del 2026-12-29

Per condividere l'addon con altre persone, ognuna con le sue preferenze.

Accettazione:

- [ ] Dalla paginetta, che resta riservata a chi gestisce, si creano, si
      rinominano e si eliminano i profili. Le altre persone ricevono solo il
      link per collegare Nuvio e l'indirizzo dell'addon.
- [ ] Ogni profilo ha il suo account Nuvio, i suoi addon, le sue righe,
      categorie e lingue nascoste, e il suo indirizzo. Uno nuovo parte dalle
      impostazioni di base.
- [ ] Cambiare un profilo non tocca gli altri. Il profilo di chi c'era già
      conserva scelte e indirizzo.
- [ ] L'indirizzo di un profilo si può cambiare; quello vecchio, e quello di un
      profilo eliminato, rispondono 404. Eliminando un profilo si cancellano
      le sue scelte e la sua sessione Nuvio.
- [ ] Le immagini e i testi presi dagli addon di un profilo non compaiono negli
      altri: possono contenere le sue chiavi.
- [ ] Gli addon delle altre persone non possono far raggiungere al server la
      rete di casa o gli altri servizi.

### META-008 · Categorie

Stato: in corso

Accettazione:

- [ ] Azione, commedia, horror e le altre categorie di film e serie sono righe
      dell'addon, con i titoli più popolari che si possono vedere in Italia.
- [ ] Si accendono e si spengono con un tocco dalla sezione «Categorie»; si
      spostano e si rinominano come le altre righe. All'inizio sono accese le
      principali.
- [ ] Rispettano le lingue nascoste.
- [ ] Le altre righe si possono filtrare per categoria, nelle app che lo fanno.
- [ ] I nomi delle categorie sono in italiano anche nelle schede delle serie.

### META-007 · Paginetta a sezioni

Stato: in corso

Accettazione:

- [ ] Ogni sezione si apre e si chiude, e all'inizio sono tutte chiuse. Solo
      l'account si apre da solo se è da collegare.
- [ ] Da chiusa, ogni sezione dice già l'essenziale: quante righe accese,
      quanti addon, se c'è un problema.
- [ ] Gli addon si dividono da soli in cataloghi, torrent e fonti video,
      sottotitoli e da controllare. I plugin hanno la loro sezione.

### META-006 · Unico fornitore per ron1n-tvOS

Stato: in corso

ron1n-tvOS prende da qui tutto quello che mostra di film e serie. Oltre al
protocollo Stremio, che le altre app ignorano senza problemi:

- [ ] `/meta/<tipo>/<id>/solo=scheda.json`: la scheda senza episodi, con slogan,
      stagioni, ultimo e prossimo episodio e titoli simili in `app_extras`.
- [ ] `/meta/series/<id>/solo=stagione-N.json`: gli episodi di una stagione.
- [ ] `/meta/<tipo>/<id>/solo=titolo.json`: il titolo come in una riga.
- [ ] `/catalog/movie/uscite.json`: i film in uscita in Italia, con la data.
- [ ] Ogni titolo porta il suo numero TMDB in `app_extras.tmdbId`.
- [ ] Simili e uscite rispettano le lingue nascoste, tranne quella del titolo
      aperto: tra i simili di un anime restano gli anime.

### META-005 · Indirizzo protetto

Stato: in corso

Accettazione:

- [ ] L'addon risponde solo sotto `/a/<segreto>/`. Paginetta e API stanno
      dietro Cloudflare Access.
- [ ] Gli indirizzi degli altri addon, che possono contenere chiavi, non
      escono dal server: né dalla paginetta, né dai log.

## Note

- Gli episodi seguono la numerazione di TMDB, come ron1n-tvOS. Dagli altri
  addon si copia solo da stagioni con lo stesso numero di episodi.
- I dati stanno in un file SQLite in `/data`: scelte, sessione di Nuvio e
  copie dei risultati.
