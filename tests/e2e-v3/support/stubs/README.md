# Stubs de API por módulo (E2E v3)

Um arquivo `<modulo>.js` por pasta de `web/src/modules/<modulo>/`, por exemplo:

```js
// Dados de teste apenas. Formato copiado da rota Flask real (cite o arquivo).
export default {
  '/api/exemplo': { items: [] },
  '/api/exemplo/erro': () => ({ status: 403, body: { error: 'forbidden' } }),
};
```

`support/net.js` carrega todos. Um caminho só pode aparecer em um arquivo.
Para variar por teste use `net.override['/api/x'] = ...` no próprio spec.
