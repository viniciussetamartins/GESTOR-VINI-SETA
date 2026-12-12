const SUPABASE_URL = 'https://joeswmohdcazikssvhkr.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpvZXN3bW9oZGNhemlrc3N2aGtyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMzNTExNDYsImV4cCI6MjEwODkyNzE0Nn0.ixrukIdRG4RhC_RTrO9dqrH4uywhRw_hCOeNZqpR5Cg';

function normalizedRoutine(student) {
  if (!Array.isArray(student?.routine)) return [];

  return student.routine
    .map(item => ({
      day: Number(item.day),
      time: String(item.time || '')
    }))
    .filter(item =>
      Number.isInteger(item.day) &&
      item.day >= 0 &&
      item.day <= 6 &&
      item.time
    );
}

function recurringAppointmentsForDate(data, dateString) {
  const selectedDate = new Date(`${dateString}T12:00:00`);
  const weekday = selectedDate.getDay();

  return data.students
    .filter(student =>
      student.status === 'Ativo' &&
      (student.modality === 'Presencial' || student.modality === 'Híbrido')
    )
    .flatMap(student =>
      normalizedRoutine(student)
        .filter(item => item.day === weekday)
        .map(item => ({
          id: `routine-${student.id}-${dateString}-${item.time}`,
          title: `Treino — ${student.name}`,
          studentId: student.id,
          type: 'Treino presencial',
          date: dateString,
          time: item.time,
          duration: 60,
          status: 'Agendado',
          notes: 'Horário fixo automático',
          recurring: true
        }))
    );
}

function appointmentsForDate(data, dateString) {
  const manual = data.appointments.filter(
    appointment => appointment.date === dateString
  );

  const exceptions = data.routineExceptions;

  const recurring = recurringAppointmentsForDate(data, dateString).filter(routine =>
    !exceptions.some(exception =>
      exception.studentId === routine.studentId &&
      exception.originalDate === dateString &&
      exception.originalTime === routine.time
    ) &&
    !manual.some(appointment =>
      appointment.studentId === routine.studentId &&
      appointment.time === routine.time &&
      appointment.status !== 'Cancelado'
    )
  );

  return [...manual, ...recurring]
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}

function countPlannedAppointments(data, date, appointments, exceptions) {
  const plannedManual = data.appointments.filter(appointment =>
    appointment.date === date ||
    appointment.previousSlots?.some(slot => slot.date === date)
  );

  const uncoveredRoutine = appointments.filter(appointment =>
    appointment.recurring &&
    !plannedManual.some(manual =>
      manual.studentId === appointment.studentId &&
      (
        (manual.date === date && manual.time === appointment.time) ||
        manual.previousSlots?.some(slot => slot.date === date && slot.time === appointment.time)
      )
    )
  );

  const originalRoutineSlots = exceptions.filter(exception =>
    !exception.id || !plannedManual.some(manual => manual.routineRescheduleId === exception.id)
  );

  return plannedManual.length + uncoveredRoutine.length + originalRoutineSlots.length;
}

const formatDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function summarize(state, date) {
  const data = { students: [], appointments: [], dues: [], routineExceptions: [], ...state };
  if (!Array.isArray(data.routineExceptions)) data.routineExceptions = [];

  const month = date.slice(0, 7);
  const appointments = appointmentsForDate(data, date);
  const exceptions = data.routineExceptions.filter(item => item.originalDate === date);
  const remaining = appointments.filter(item =>
    item.status !== 'Cancelado' && item.status !== 'Concluído'
  );
  const students = new Map(data.students.map(student => [student.id, student.name]));
  const dues = data.dues.filter(due => due.month === month);
  const pending = dues.filter(due => due.status !== 'Pago');

  return {
    date,
    agenda: {
      planned: countPlannedAppointments(data, date, appointments, exceptions),
      completed: appointments.filter(item => item.status === 'Concluído').length +
        exceptions.filter(item => item.action === 'completed').length,
      remaining: remaining.map(item => ({
        time: item.time,
        title: item.title,
        student: students.get(item.studentId) ?? null,
        type: item.type,
        status: item.status,
      })),
    },
    receivables: {
      month,
      issuedCount: dues.length,
      paidCount: dues.length - pending.length,
      pendingStudentCount: new Set(pending.map(due => due.studentId).filter(Boolean)).size,
      pending: pending.map(due => ({
        student: students.get(due.studentId) ?? null,
        dueDate: due.dueDate,
        amount: Number(due.amount || 0),
      })),
    },
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const authorization = req.headers.authorization;
  if (typeof authorization !== 'string' || !/^Bearer [^\s]+$/i.test(authorization)) {
    return res.status(401).json({ error: 'authentication_required' });
  }

  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: authorization };

  try {
    const auth = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (auth.status === 401 || auth.status === 403) {
      return res.status(401).json({ error: 'invalid_session' });
    }
    if (!auth.ok) throw new Error('Authentication service unavailable');

    const user = await auth.json();
    if (!user.id) return res.status(401).json({ error: 'invalid_session' });

    const encodedClaims = authorization.split(' ')[1].split('.')[1];
    const { client_id: clientId } = JSON.parse(Buffer.from(encodedClaims, 'base64url'));
    if (clientId && clientId !== '931a2f0c-ca70-468a-a018-49cc583f5874') {
      return res.status(403).json({ error: 'unrecognized_oauth_client' });
    }

    const query = new URLSearchParams({ select: 'data', user_id: `eq.${user.id}`, limit: '1' });
    const path = clientId ? 'rpc/gestor_chatgpt_state' : `app_state?${query}`;
    const result = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      headers,
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw new Error('Gestor data unavailable');

    const payload = await result.json();
    const state = clientId ? payload : payload[0]?.data;
    if (!state) return res.status(404).json({ error: 'gestor_state_not_found' });

    const parts = Object.fromEntries(formatDate.formatToParts().map(({ type, value }) => [type, value]));
    return res.status(200).json(summarize(state, `${parts.year}-${parts.month}-${parts.day}`));
  } catch {
    return res.status(502).json({ error: 'gestor_unavailable' });
  }
};
