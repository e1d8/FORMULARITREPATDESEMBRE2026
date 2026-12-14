# Firestore per a la classificatòria de l’Open Trepa’t

El formulari publicable a GitHub Pages funciona com a demostració. Els perfils i els resultats es mantenen en memòria durant la visita.

La guia següent documenta la versió que es va utilitzar durant la competició. La connexió es conserva en [firestore-client.js](firestore-client.js) i el guardat original en [participant-store.js](participant-store.js). La classificatòria utilitzava el document `events/trepat-open-2026`.

## 1. Crea el projecte gratuït

1. Obri la [consola de Firebase](https://console.firebase.google.com/) i crea un projecte dedicat a la classificatòria amb el pla **Spark**. Pots prescindir de Google Analytics.
2. En **Firestore Database**, prem **Crea una base de dades**. Tria l’edició **Standard**, l’identificador **(default)**, la regió **Madrid (europe-southwest1)** i el **mode de producció**. Confirma la regió abans de continuar, perquè després no es pot canviar. [Edicions de Firestore](https://firebase.google.com/docs/firestore/editions), [ubicacions disponibles](https://firebase.google.com/docs/firestore/locations).
3. En **Configuració del projecte → Les teues aplicacions**, registra una aplicació **Web** amb la icona **</>**. Copia l’objecte `firebaseConfig` que dona la consola i enganxa’l en [firebase-config.js](firebase-config.js) en lloc de `null`. La línia ha de començar per `export const firebaseConfig = {`. Esta configuració és pública i pot estar al repositori de GitHub Pages. [Registre de l’aplicació web](https://firebase.google.com/docs/web/setup).

## 2. Publica les regles

En **Firestore Database → Regles**, substitueix el contingut pel fitxer [firestore.rules](firestore.rules) i prem **Publica**. Si ja tens la CLI de Firebase configurada, ho pots fer amb `firebase deploy --only firestore:rules --project ID_DEL_PROJECTE` des de l’arrel del repositori.

La classificació, amb el nom i la categoria, és pública. Qualsevol persona que conega un dorçal pot editar-ne el perfil i els resultats. Les regles validen el format i limiten cada edició a les dades del perfil o al resultat d’un bloc. L’administració del document de puntuació i l’eliminació de participants es fan des de la consola.

## 3. Carrega el repartiment oficial

1. El repartiment oficial està en [competition-config.js](competition-config.js). Els nivells del 3 al 7 tenen **7, 9, 5, 5 i 4** blocs, respectivament. Cada número de l’1 al 30 apareix una sola vegada.
2. Deixa `flashEnabled` en `true` per aplicar el bonus de Flaix. Amb el repartiment oficial, fer els 30 blocs al primer intent dona **1.255 punts**. Fer-los tots encadenats dona **950 punts**, que també és el màxim si es desactiva el bonus.
3. Amb Node.js instal·lat, executa des de l’arrel del repositori.

   ```sh
   node scripts/print-firestore-scoring.mjs
   ```

4. En **Firestore Database → Data → events → trepat-open-2026**, actualitza el camp `scoringJson` de tipus **string** amb la línia del terminal, amb les claus inicial i final.
5. Si canvies la configuració, recarrega els formularis que estiguen oberts. LiveLeaderboard detectarà el canvi i l’aplicarà en la pròxima publicació.

## 4. Comprova la publicació

1. En local, executa `python3 -m http.server 8000` des de l’arrel del repositori. Entra a [localhost:8000](http://localhost:8000/) i comprova que es carrega la configuració i s’obri la modal del perfil. Esta web apunta al projecte que hi ha en `firebase-config.js`, també quan la visites en local.
2. Puja els fitxers a la branca que publica GitHub Pages. Obri [la web de la classificatòria](https://e1d8.github.io/FORMULARITREPATDESEMBRE2026/). Amb una sessió nova, comprova que l’enllaç [del bloc 12](https://e1d8.github.io/FORMULARITREPATDESEMBRE2026/?bloc=12) demana el perfil primer. Després que es guarde el perfil, s’obri la modal del bloc.
3. Quan entre un participant real, comprova en **Firestore Database → Dades** que el document amb el seu dorçal conté les dades del perfil i, en registrar un bloc, el resultat en `results`. En recarregar la web en el mateix navegador, ha de recuperar el mateix dorçal.

Les proves amb dades fictícies es fan en l’emulador de Firestore i estan aïllades del projecte de l’Open. Les dades de l’antic formulari de pràctiques quedaren en un magatzem local separat.

## Publicar i consultar la classificació

Les regles i l’exempció d’indexació es gestionen des d’este repositori. En el projecte `trepatcompeti`, desplega les regles i els índexs de Firestore amb la CLI.

```sh
npx --yes firebase-tools deploy --only firestore:rules,firestore:indexes --project trepatcompeti
```

Obri LiveLeaderboard en un únic ordinador operatiu i deixa la web oberta, amb el repòs desactivat. Qualsevol clic en la pantalla obri la modal de publicació. Quan els participants i la puntuació estiguen sincronitzats, el publicador crearà `events/trepat-open-2026/publicResults/current` si falta, i el revisarà cada cinc minuts. La classificació pública es pot sobreescriure sense iniciar sessió amb un document que passe les regles.

Abans de canviar el visor públic, comprova en **Firestore Database → Data** que `current` conté els resultats esperats. En acabar el registre, obri la modal i prem **Publica i atura**. Si arriben més canvis durant el cicle final, espera la confirmació de sincronització i torna a prémer el botó. **Reprén** torna a activar el publicador en el mateix navegador.

### Exemple de lectura

El visor públic guarda en memòria una lectura de `current` per cada càrrega de pàgina. Per integrar la mateixa lectura en una altra pàgina, copia [results-reader.js](results-reader.js), [public-results.js](public-results.js), [firestore-client.js](firestore-client.js), [firebase-config.js](firebase-config.js) i [scoring.js](scoring.js) a la mateixa carpeta.

```html
<p id="estat" role="status"></p>
<ol id="classificacio"></ol>
<script type="module">
  import { readClassification } from './results-reader.js';

  const status = document.querySelector('#estat');
  const list = document.querySelector('#classificacio');
  const format = new Intl.NumberFormat('ca-ES', { useGrouping: 'always' });

  status.textContent = 'S’està carregant la classificació…';
  try {
    const records = await readClassification();
    list.replaceChildren(...records.map(({ dorsal, name, category, total }) => {
      const row = document.createElement('li');
      row.textContent = '#' + dorsal + ' · ' + name + ' · ' + category + ' · ' + format.format(total) + ' pts';
      return row;
    }));
    status.textContent = records.length ? '' : 'Encara no hi ha resultats publicats.';
  } catch {
    status.textContent = 'No s’ha pogut carregar la classificació. Recarrega la pàgina.';
  }
</script>
```

El projecte gratuït inclou 50.000 lectures i 20.000 escriptures al dia. [Quotes de Firestore](https://firebase.google.com/docs/firestore/quotas).
