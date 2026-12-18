const SUPABASE_URL = 'https://joeswmohdcazikssvhkr.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpvZXN3bW9oZGNhemlrc3N2aGtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNTExNDYsImV4cCI6MjEwODkyNzE0Nn0.ixrukIdRG4RhC_RTrO9dqrH4uywhRw_hCOeNZqpR5Cg';

module.exports = async function assistant(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).end();
  const authorization = req.headers.authorization;
  if (!/^Bearer \S+$/i.test(authorization || '')) return res.status(401).end();
  const question = req.body?.question;
  if (typeof question !== 'string' || !question.trim() || question.length > 500) {
    return res.status(400).end();
  }
  const key = process.env.OPENAI_API_KEY;
  const owner = process.env.GESTOR_ASSISTANT_EMAIL;
  if (!key || !owner) return res.status(503).end();

  try {
    const auth = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: authorization },
      signal: AbortSignal.timeout(4000)
    });
    if (!auth.ok) return res.status(401).end();
    const user = await auth.json();
    if (!user.email_confirmed_at || user.email?.toLowerCase() !== owner.trim().toLowerCase()) {
      return res.status(403).end();
    }
    const topics = ['hoje','amanha','semana','pendentes','receitas','outro'];
    const result = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(9000),
      body: JSON.stringify({
        model: 'gpt-4.1-mini',
        store: false,
        max_output_tokens: 60,
        instructions: 'Classifique a pergunta. hoje e amanha são agendas. semana é total de aulas realizadas desde segunda. pendentes são mensalidades a receber no mês. receitas são entradas profissionais recebidas no mês. Para outros períodos, alterações ou temas use outro.',
        input: question,
        text: { format: {
          type: 'json_schema', name: 'consulta', strict: true,
          schema: { type: 'object', properties: { topic: { type: 'string', enum: topics } },
            required: ['topic'], additionalProperties: false }
        }}
      })
    });
    if (!result.ok) return res.status(502).end();
    const payload = await result.json();
    const message = payload.output.find(item => item.type === 'message');
    const { topic } = JSON.parse(message.content[0].text);
    if (!topics.includes(topic)) return res.status(502).end();
    return res.status(200).json({ topic });
  } catch {
    return res.status(502).end();
  }
};
