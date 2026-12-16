# CalBlapp per a ChatGPT

Configuració vigent que substitueix la introspecció externa del pilot inicial. El servidor és independent del mòdul antic. Les consultes estan definides a src/app/api/chatgpt/mcp/catalog.mjs. Només s'exposen els camps enumerats. Les consultes temporals admeten fins a 31 dies. Els resultats tenen 20 files per pàgina, amb límit de 3.000 registres abans del filtre local. Contrasteu les respostes buides amb l'aplicació, especialment torns i espais, on el servei pot retornar una llista buida en cas d'error.

## Activació privada a Preview

1. Confirmeu que les regles efectives de Firestore impedeixen qualsevol accés dels clients web a _calblayMcpGrants, incloses regles generals. Només Firebase Admin hi ha d'accedir. Verifiqueu la sessió NextAuth del domini de proves i que el compte i el document d'administrador coincideixin.
2. Limiteu les variables a la branca de proves. CB_MCP_USER_DOC_ID i CB_MCP_ADMIN_EMAIL identifiquen el titular. CB_MCP_RESOURCE és l'URL HTTPS exacta del domini estable amb /api/chatgpt/mcp. Genereu CB_MCP_SIGNING_KEY amb 32 bytes aleatoris en hexadecimal i guardeu-la com a secret. No utilitzeu NEXT_PUBLIC. Activeu CB_MCP_ENABLED=true només després de les comprovacions.
3. Desplegueu la branca. Comproveu amb POST sense token que MCP respon 401 i que les metadades OAuth són accessibles des de ChatGPT. Manteniu la protecció de la resta del projecte. Si Vercel intercepta les peticions, atureu la prova i reviseu l'accés amb el responsable.
4. Afegiu el connector privat amb l'URL de CB_MCP_RESOURCE i OAuth amb CIMD. Autoritzeu la lectura des de la sessió aprovada. Compareu exemples de cada àrea amb la web i proveu el rebuig d'un segon compte. Eviteu compartir resultats de personal fora del grup autoritzat.

Només es desa estat d'autorització en una col·lecció separada. Una autorització per titular i recurs. Accés d'una hora i renovació rotatòria fins a 30 dies. Per revocar, elimineu el registre corresponent de la col·lecció amb permisos de servidor. Per desactivar tot el connector, retireu CB_MCP_ENABLED i torneu a desplegar. Reviseu també els desplegaments antics.

Proves locals amb node --test tests/chatgpt-mcp.test.cjs.
