# Ludo Galsen

Le ludo avec les règles du Sénégal, de 2 à 4 joueurs : en ligne avec un code de partie, à plusieurs sur le même appareil, ou contre des robots.

Aucune dépendance npm : il faut seulement Node.js 18 ou plus récent.

## Lancer le jeu

```bash
npm start
```

Ouvre ensuite <http://localhost:3000>. Pour lancer les tests (Node 22 ou plus) : `npm test`.

## Règles

- **Sortir** : avec un 6. Un 6 ou une prise fait relancer ; le troisième lancer de suite avec un 6 ne compte plus.
- **Jaap** : un pion attrapé reste prisonnier. Un 6 le libère, un autre 6 le ressort.
- **Lokati** : on peut attraper un pion sur sa case de départ et dans son couloir.
- **Wiri** : devant sa porte, un pion peut refaire un tour.
- **Genat** : avec un 6, un pion ressort de son couloir.
- **Barrage** : deux pions sur une case bloquent les adversaires, sauf ceux qui jouent un 6.

Chaque règle se coupe avant la partie. On joue avec un ou deux dés.

## Mettre en ligne sur Render

1. Pousse ce dossier dans un dépôt GitHub, par exemple `ludo-galsen`.
2. Sur <https://render.com>, choisis **New +**, puis **Blueprint**, puis ton dépôt.
3. Laisse **Blueprint Path** vide et clique sur **Deploy Blueprint**.

## Fichiers

- `public/engine.js` : les règles et le robot, utilisés par le serveur et la page.
- `public/index.html` : le plateau et l'interface.
- `server.js` : les parties en ligne. Les dés sont lancés ici.
- `websocket.js` : la partie WebSocket, sans dépendance.
