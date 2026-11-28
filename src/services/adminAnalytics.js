export const normalizeAdminPlan = (value) => ({ IGNITION:'IGNICION', EVOLUTION:'EVOLUCION' }[value] || value || 'SIN_PLAN');

export function buildAdminAnalytics(coaches, athletes, plan = 'ALL') {
  const selected = coaches.filter(coach => coach.account_status === 'ACTIVE' && (plan === 'ALL' || normalizeAdminPlan(coach.b2b_plan) === plan));
  const ids = new Set(selected.map(coach => coach.id));
  const managed = athletes.filter(athlete => ids.has(athlete.coach_id));
  const ranked = selected.map(coach => ({ ...coach, count: managed.filter(athlete => athlete.coach_id === coach.id).length }))
    .sort((a,b) => b.count-a.count || a.full_name.localeCompare(b.full_name));
  const counts = new Map(['IGNICION','EVOLUCION','ELITE','SIN_PLAN'].map(key => [key,0]));
  for (const athlete of managed) {
    const key = normalizeAdminPlan(athlete.b2c_plan);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return {
    ranked, managedCount: managed.length,
    withoutAthletes: ranked.filter(coach => coach.count === 0).length,
    plans: [...counts].filter(([key,count]) => key !== 'SIN_PLAN' || count > 0).map(([key,count]) => ({ key,count,percent:managed.length ? count/managed.length*100 : 0 })),
  };
}
