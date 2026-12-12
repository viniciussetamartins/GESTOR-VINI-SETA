const SUPABASE_URL = 'https://joeswmohdcazikssvhkr.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpvZXN3bW9oZGNhemlrc3N2aGtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNTExNDYsImV4cCI6MjEwODkyNzE0Nn0.ixrukIdRG4RhC_RTrO9dqrH4uywhRw_hCOeNZqpR5Cg';
const CHATGPT_CALLBACK = 'https://chatgpt.com/connector_platform_oauth_redirect';

module.exports = function consent(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).end();
  }

  const clientId = process.env.GESTOR_CHATGPT_CLIENT_ID;
  // Configure the client only after verifying OAuth restrictions in Supabase.
  const enabled = /^[0-9a-f-]{36}$/i.test(clientId || '');
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  return res.status(200).send(`<!doctype html>
<html lang="pt-BR">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Conectar Gestor Vini Seta</title>
<style>
body{margin:0;background:#101010;color:#f5f5f5;font:16px system-ui}
main{max-width:28rem;margin:12vh auto;padding:1.5rem}
form{display:grid;gap:12px}label{display:grid;gap:5px}
input,button{box-sizing:border-box;font:inherit;padding:12px;border-radius:8px}
button{background:#b91f2b;color:white;border:0;margin-right:8px;cursor:pointer}
button:disabled{opacity:.65}a{color:inherit}[hidden]{display:none}
</style>
<main>
<h1>Conectar Gestor Vini Seta</h1>
<p id="status" role="status">${enabled ? 'Verificando a solicitação…' : 'A conexão com o ChatGPT ainda está em configuração.'}</p>
<form id="login" hidden>
<label>E-mail<input name="email" type="email" autocomplete="username" required></label>
<label>Senha<input name="password" type="password" autocomplete="current-password" required></label>
<button type="submit">Entrar no Gestor</button>
</form>
<div id="choice" hidden>
<p>O ChatGPT poderá consultar os atendimentos do dia e as cobranças do mês.</p>
<button id="allow" type="button">Autorizar</button>
<button id="deny" type="button">Cancelar</button>
</div>
<p><a href="/">Voltar ao Gestor</a></p>
</main>
${enabled ? `
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script>
(async () => {
  const status = document.getElementById('status');
  const login = document.getElementById('login');
  const choice = document.getElementById('choice');
  const allow = document.getElementById('allow');
  const deny = document.getElementById('deny');
  const callback = new URL(${JSON.stringify(CHATGPT_CALLBACK)});
  const authorizationId = new URL(location.href).searchParams.get('authorization_id');
  const finish = (url) => {
    const target = new URL(url);
    if (target.origin !== callback.origin || target.pathname !== callback.pathname) {
      throw new Error('Invalid callback');
    }
    location.replace(target.href);
  };
  try {
    if (!authorizationId) {
      status.textContent = 'Inicia a conexão pelo ChatGPT para chegar até esta tela.';
      return;
    }
    const sb = window.supabase.createClient(${JSON.stringify(SUPABASE_URL)}, ${JSON.stringify(SUPABASE_ANON_KEY)});
    const showConsent = async () => {
      const { data, error } = await sb.auth.oauth.getAuthorizationDetails(authorizationId);
      if (error || !data) throw new Error('Invalid request');
      if (data.redirect_url) {
        finish(data.redirect_url);
        return;
      }
      if (data.client?.id !== ${JSON.stringify(clientId)} || data.redirect_uri !== callback.href) {
        throw new Error('Unrecognized client');
      }
      status.textContent = 'Autorizar acesso de leitura para o ChatGPT?';
      choice.hidden = false;
    };
    login.addEventListener('submit', async (event) => {
      event.preventDefault();
      const button = login.querySelector('button');
      const { email, password } = Object.fromEntries(new FormData(login));
      button.disabled = true;
      try {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) {
          status.textContent = 'Não foi possível entrar. Confere teu e-mail e tua senha.';
          return;
        }
        login.reset();
        login.hidden = true;
        await showConsent();
      } catch {
        status.textContent = 'Não foi possível validar a solicitação de conexão.';
      } finally {
        button.disabled = false;
      }
    });
    async function decide(approved) {
      allow.disabled = deny.disabled = true;
      try {
        const result = approved
          ? await sb.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
          : await sb.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true });
        if (result.error || !result.data?.redirect_url) throw new Error('Decision failed');
        finish(result.data.redirect_url);
      } catch {
        status.textContent = 'Não foi possível registrar a decisão. Tenta novamente.';
        allow.disabled = deny.disabled = false;
      }
    }
    allow.addEventListener('click', () => decide(true));
    deny.addEventListener('click', () => decide(false));
    const { data } = await sb.auth.getSession();
    if (data.session) await showConsent();
    else {
      status.textContent = 'Entra com tua conta do Gestor para continuar.';
      login.hidden = false;
    }
  } catch {
    status.textContent = 'Não foi possível validar a solicitação de conexão.';
  }
})();
</script>` : ''}
</html>`);
};
