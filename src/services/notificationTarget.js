const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function notificationTarget(notification) {
  const { recipient_role: role, resource_type: resource, resource_id: id, type } = notification;
  if (resource === 'CHAT_MESSAGE' && uuid.test(id || '')) return '/chat';
  if (role === 'COACH') {
    if ((resource === 'ATHLETE' || resource === 'ROUTINE') && uuid.test(id || '')) {
      const tab = type === 'ROUTINE_REVIEW' ? 'training' : (type === 'NUTRITION_REVIEW' || type === 'NUTRITION_PROPOSAL' || type === 'NUTRITION_BASE_READY') ? 'nutrition' : 'overview';
      return `/coach/client/${encodeURIComponent(id)}?tab=${tab}`;
    }
    return '/coach';
  }
  if (role === 'ATHLETE') {
    if (type === 'ROUTINE_APPROVED') return '/client/entrenamiento';
    if (type === 'NUTRITION_UPDATED' || type === 'NUTRITION_SURVEY_REQUEST') return '/client/arquitecto';
    return '/client';
  }
  return role === 'SUPER_ADMIN' ? '/super-admin' : null;
}
