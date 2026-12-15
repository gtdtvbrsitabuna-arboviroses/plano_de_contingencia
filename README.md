# Plano Municipal de Contingência das Arboviroses · Região de Saúde de Itabuna

Sistema do NRS Sul para elaboração, avaliação e validação dos planos municipais de contingência
das arboviroses dos 22 municípios da Região de Saúde de Itabuna.

- `index.html` – aplicação (abre pelo GitHub Pages)
- `supa.js` – ligação com o banco de dados (Supabase), login e gravação
- `supabase.js`, `docx.umd.js` – bibliotecas usadas pela aplicação
- `docs/` – documentos norteadores disponíveis na biblioteca do sistema
- `.github/workflows/manter-ativo.yml` – tarefa que roda a cada 3 dias para o Supabase não pausar

A chave que aparece nos arquivos é a *publishable key*, feita para ficar no navegador.
O acesso aos dados é controlado pelas regras de cada município no banco.
Nunca coloque a *secret key* neste repositório.
