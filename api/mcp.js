const { URL } = require('node:url');

const SITE = 'https://gestor-vini-seta.vercel.app';
const CLIENT_ID = '931a2f0c-ca70-468a-a018-49cc583f5874';
const METADATA = SITE + '/.well-known/oauth-protected-resource/api/mcp';
const TOOL = {
  name: 'consultar_resumo_gestor',
  description: 'Consulta os atendimentos de hoje e as cobranças do mês no Gestor Vini Seta. Horários de Brasília.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

function requestAuthorization(res) {
  res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${METADATA}"`);
  return res.status(401).json({ error: 'authentication_required' });
}

module.exports = async function mcp(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.query?.metadata === '1') {
    if (req.method !== 'GET') return res.status(405).end();
    return res.status(200).json({
      resource: SITE + '/api/mcp',
      authorization_servers: ['https://joeswmohdcazikssvhkr.supabase.co/auth/v1'],
      bearer_methods_supported: ['header'],
      scopes_supported: ['openid', 'offline_access'],
    });
  }

  const url = new URL(req.url, SITE);
  if (req.headers.origin && req.headers.origin !== 'https://chatgpt.com' &&
      req.headers.origin !== url.origin) {
    return res.status(403).end();
  }

  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string' || !/^Bearer [^\s]+$/i.test(authorization)) {
    return requestAuthorization(res);
  }
  try {
    const claims = JSON.parse(Buffer.from(authorization.split(' ')[1].split('.')[1], 'base64url'));
    if (claims.client_id !== CLIENT_ID) return requestAuthorization(res);
  } catch {
    return requestAuthorization(res);
  }
  // The protected summary verifies the bearer token before returning any data.

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end();
  }

  let message;
  try {
    message = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (message?.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return res.status(400).json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } });
  }
  if (message.id === undefined) return res.status(202).end();

  const reply = (result) => res.status(200).json({ jsonrpc: '2.0', id: message.id, result });
  const error = (code, messageText) => res.status(200).json({
    jsonrpc: '2.0', id: message.id, error: { code, message: messageText },
  });

  switch (message.method) {
    case 'initialize': {
      const requested = message.params?.protocolVersion;
      const supported = ['2025-11-25', '2025-06-18', '2025-03-26'];
      return reply({
        protocolVersion: supported.includes(requested) ? requested : supported[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'gestor-vini-seta', version: '1.0.0' },
      });
    }
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: [TOOL] });
    case 'tools/call':
      if (message.params?.name !== TOOL.name) return error(-32602, 'Unknown tool');
      try {
        const result = await fetch(SITE + '/api/resumo', {
          headers: { Authorization: authorization },
          signal: AbortSignal.timeout(12000),
        });
        if (result.status === 401) return requestAuthorization(res);
        if (!result.ok) throw new Error('Summary unavailable');
        const summary = await result.json();
        return reply({ content: [{ type: 'text', text: JSON.stringify(summary) }] });
      } catch {
        return reply({
          isError: true,
          content: [{ type: 'text', text: 'Não foi possível consultar o Gestor.' }],
        });
      }
    default:
      return error(-32601, 'Method not found');
  }
};
