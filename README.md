# Brasil Vida RP

Protótipo multiplayer 3D de roleplay brasileiro.

## Contas, login social e salvamento

O servidor usa PostgreSQL para guardar o perfil do personagem (nome, dinheiro, emprego, posição e rotação). O login pode ser feito com Google e/ou Facebook usando Passport. Sem configurar banco e provedores OAuth, o projeto continua aceitando visitantes para desenvolvimento, mas o progresso de visitantes não é persistido.

### Variáveis de ambiente

Configure no serviço do servidor (por exemplo, em Render > Environment):

- `DATABASE_URL`: URL de conexão de um banco PostgreSQL persistente.
- `SESSION_SECRET`: segredo aleatório forte para assinar sessões. Não reutilize senhas e não publique esse valor.
- `APP_URL`: URL pública do jogo, por exemplo `https://seu-servico.onrender.com`.
- `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`: credenciais OAuth 2.0 do Google.
- `FACEBOOK_APP_ID` e `FACEBOOK_APP_SECRET`: credenciais do app Meta/Facebook.
- `DATABASE_SSL=false`: opcional, somente se o provedor do PostgreSQL exigir conexão sem SSL.

Para ativar apenas um provedor, configure somente as duas variáveis dele. Quando pelo menos um provedor estiver configurado junto com PostgreSQL, o servidor exige login social antes de aceitar a entrada no mundo.

### URLs de retorno OAuth

Cadastre exatamente estas URLs nos painéis de desenvolvedor dos provedores:

- Google: `https://seu-servico.onrender.com/auth/google/callback`
- Facebook: `https://seu-servico.onrender.com/auth/facebook/callback`

Substitua o domínio pelo mesmo valor configurado em `APP_URL`. No Google Cloud Console, configure a tela de consentimento OAuth e um cliente OAuth do tipo aplicação Web. No Meta for Developers, configure o produto Facebook Login e a URL de redirecionamento OAuth válida.

### Banco de dados

Na primeira inicialização, o servidor cria as tabelas `players` e `user_sessions`. Use um PostgreSQL persistente e mantenha `DATABASE_URL` configurada. O endpoint `/health` informa se o banco está conectado.

### Observações

- Nunca coloque client secrets ou `SESSION_SECRET` no código, no GitHub ou no navegador.
- Google e Facebook exigem que o dono do projeto crie e autorize as credenciais nos respectivos painéis.
- Cada provedor cria/identifica a conta pela combinação provedor + ID do usuário. O email não é usado como senha.
- O jogo ainda é um protótipo; o salvamento cobre o perfil básico, não todos os estados temporários (por exemplo, uma entrega em andamento).
