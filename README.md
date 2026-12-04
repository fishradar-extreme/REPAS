# REPAS Cloud V2

Version Cloudflare du planning REPAS. Le site et l’API partagent la même origine HTTPS. Le design et le moteur de rotation de l’application d’origine sont conservés dans `cloudflare/public/`. L’ancienne page GitHub Pages informe du changement d’adresse, sans exposer de lien d’invitation ni rediriger ses anciens paramètres.

## Organisation

- `cloudflare/public/` : interface HTML/CSS/JS originale adaptée à Cloudflare.
- `cloudflare/entry.mjs`, `worker.mjs`, `food_worker.mjs`, `pin_auth.mjs` : Worker et API.
- `cloudflare/schema.sql`, `pin_schema.sql` : schémas D1 (sans données).
- `cloudflare/wrangler.example.json` : exemple sans identifiant de base ni secret.
- `cloudflare/test*.mjs`, `demo.json` : tests et données fictives uniquement.

## Tests hors ligne

Node.js 22.13+ (ou une version ultérieure compatible avec `node:sqlite`). Depuis `cloudflare/` :

```sh
node test.mjs
node test_entry.mjs
node test_pin.mjs
```

Les tests utilisent une base SQLite en mémoire pour simuler D1 et n'appellent pas le service réel.

## Maintenance

Le déploiement de production est volontairement manuel, hors GitHub Pages. Aucun workflow ne déploie automatiquement ce dépôt. Utiliser uniquement la configuration privée de production vérifiée par son mainteneur. L’exemple Wrangler doit être complété avec l’identifiant D1 approprié. Le Worker est verrouillé sur l’origine de production actuelle ; une autre installation nécessite de revoir explicitement les deux contrôles d’origine et les tests. Ne jamais initialiser ou réimporter une base existante pour une simple mise à jour.

Les secrets Cloudflare nécessaires sont `PROFILE_ENCRYPTION_KEY`, `TEAM_INVITATION_HASH` et `ADMIN_CODE_HASH`. Ne jamais les publier. Les jetons d’invitation et de secours, les PIN, les exports SQL, les sauvegardes et les données de l’équipe doivent rester privés. La sélection du prénom repose sur la confiance, non sur une preuve d’identité. Les données alimentaires ne doivent être renseignées que volontairement.

L’ancienne clé JSONBin, si elle a été publiée, doit être révoquée par son propriétaire après validation de la bascule : supprimer son code actuel ne retire pas la clé de l’historique Git.

## Absences personnelles

Un invité ne peut créer ou supprimer que ses propres absences après sélection de son prénom. Le même jeton individuel est utilisé pour les profils alimentaires et les absences. L’administrateur conserve les droits sur toute l’équipe. Le choix initial du prénom repose sur la confiance. Le lien commun seul ne permet plus d’écrire les absences.

Test complémentaire hors ligne : `node test_absences.mjs` depuis `cloudflare/`.
