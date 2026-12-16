# Accés a Firestore des de CalBlapp

Proposta de migració. Aquest directori no canvia les regles publicades. Les regles candidates bloquegen tot accés directe dels clients a Firestore, també amb Firebase Auth. Les API amb Admin SDK fan servir IAM i han de comprovar els permisos. Firebase Storage té regles separades.

## Verificació

- Executeu node --test tests/private-views.test.cjs amb les dependències del projecte.
- En una carpeta temporal creeu firebase.json amb el contingut següent i copieu-hi firestore.candidate.rules.

```json
{"firestore":{"rules":"firestore.candidate.rules"},"emulators":{"firestore":{"host":"127.0.0.1","port":8791}}}
```

- Executeu firebase emulators:start --only firestore --project demo-calblay en aquella carpeta. A l'arrel del repositori executeu node --test tests/firestore-deny.test.cjs amb FIRESTORE_EMULATOR_HOST=127.0.0.1:8791. La prova només escriu dades fictícies a l'emulador local i s'omet sense la variable.
- A Preview contrasteu fitxa de finca i responsables des d'Incidències, producció des d'Esdeveniments i plantilles amb un cap i Direcció. Proveu també un usuari sense permisos. Reviseu els clients externs, versions instal·lades i processos que encara utilitzen Firebase client. Verifiqueu permisos de les altres API per separat.

## Ordre de publicació amb aprovació

1. Deseu una còpia de les regles actives. Verifiqueu que el projecte i la base de dades seleccionats siguin els correctes. No desplegueu el fitxer de mostra de l'arrel.
2. Publiqueu primer el codi revisat. Comproveu les pantalles i actualitzeu els clients antics.
3. Proveu les regles candidates en un projecte separat. Després de validar, publiqueu les regles revisades. Verifiqueu denegació a users i _calblayMcpGrants amb i sense sessió i torneu a provar les pantalles.
4. Si falla una pantalla, manteniu el connector desactivat i corregiu la ruta o el client afectat. Eviteu restablir l'accés públic general. Manteniu el connector desactivat fins a verificar els permisos efectius i integrar aquests canvis a la branca del connector.
