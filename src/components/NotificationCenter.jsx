import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../contexts/ThemeContext';
import { notificationTarget } from '../services/notificationTarget';
import { Bell, BellRing, CheckCheck, Circle, Inbox, Radio, Trash2, X, RefreshCw } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext';
import {
  disableGenesisPush,
  enableGenesisPush,
  getGenesisPushStatus,
} from '../services/pushNotifications';

const formatNotificationDate = (value, locale) => {
  if (!value) return '';

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return '';

  return new Intl.DateTimeFormat(
    locale === 'en' ? 'en-US' : 'es-US',
    { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }
  ).format(date);
};

const notificationTypeLabel = (type, copy) => {
  const labels = {
    NUTRITION_SURVEY_REQUEST: copy('Nueva encuesta nutricional', 'New nutrition survey'),
    GOAL_CHANGE_REQUEST: copy('Nueva evaluación', 'New assessment'),
    GOAL_CHANGE_REVIEW: copy('Revisar objetivo', 'Review objective'),
    GOAL_CHANGE_APPROVED: copy('Objetivo aprobado', 'Objective approved'),
    GOAL_CHANGE_UPDATED: copy('Revisión de objetivo', 'Objective review'),
    PROTOCOL_REASSESSMENT_REQUEST: copy('Actualiza tu evaluación', 'Update your assessment'),
    PROTOCOL_REASSESSMENT_REVIEW: copy('Evaluación lista para revisar', 'Assessment ready for review'),
    PROTOCOL_REASSESSMENT_APPROVED: copy('Evaluación aprobada', 'Assessment approved'),
    PROTOCOL_REASSESSMENT_UPDATED: copy('Evaluación actualizada', 'Assessment updated'),
    NUTRITION_BASE_READY: copy('Base nutricional lista', 'Nutrition base ready'),
    NUTRITION_PROPOSAL: copy('Propuesta nutricional por revisar', 'Nutrition proposal to review'),
    PROGRAM_UPDATED: copy('Programa actualizado', 'Program updated'),
    NEW_ATHLETE: copy('Nuevo atleta', 'New athlete'),
    ROUTINE_APPROVED: copy('Rutina aprobada', 'Routine approved'),
    NUTRITION_REVIEW: copy('Revisar nutrición', 'Nutrition review'),
    NUTRITION_UPDATED: copy('Plan nutricional actualizado', 'Nutrition plan updated'),
    CHAT_MESSAGE: copy('Nuevo mensaje', 'New message'),
    PROGRAM_ACTIVATED: copy('Programa activado', 'Program activated'),
    PROGRAM_EXPIRING: copy('Programa por vencer', 'Program expiring'),
    ROUTINE_REVIEW: copy('Auditor\u00eda requerida', 'Review required'),
    ADMIN_REQUEST: copy('Solicitud administrativa', 'Administrative request'),
    ACCOUNT_SECURITY: copy('Seguridad de cuenta', 'Account security'),
  };

  return labels[type] || copy('Actividad del sistema', 'System activity');
};

const notificationMessage = (type, copy, fallback) => {
  const messages = {
    NUTRITION_SURVEY_REQUEST: copy('Tu entrenador solicitó una nueva encuesta nutricional.', 'Your coach requested a new nutrition survey. Open The Architect to respond.'),
    GOAL_CHANGE_REQUEST: copy('Tu entrenador solicitó una evaluación para revisar tu objetivo.', 'Your coach requested a new goal assessment. Open your dashboard to respond.'),
    GOAL_CHANGE_REVIEW: copy('Un atleta respondió la evaluación de cambio de objetivo.', 'An athlete submitted a goal-change assessment. Open their record to review it.'),
    GOAL_CHANGE_APPROVED: copy('Tu entrenador revisó el cambio de objetivo.', 'Your coach reviewed your goal change. Check the decision and instructions on your dashboard.'),
    GOAL_CHANGE_UPDATED: copy('Hay una actualización en tu cambio de objetivo.', 'Your goal-change request has been updated. Check the decision on your dashboard.'),
    PROTOCOL_REASSESSMENT_REQUEST: copy(
      'Tu entrenador solicita actualizar tu evaluación. Revisa tus objetivos, actividad y preferencias para preparar una propuesta adaptada a tu situación actual. Tu historial y tu plan vigente se conservarán.',
      'Your coach is asking you to update your assessment. Review your goals, activity and preferences so a proposal can be prepared for your current situation. Your history and current plan will be kept.'
    ),
    PROTOCOL_REASSESSMENT_REVIEW: copy(
      'Un atleta completó la actualización de su evaluación. Revísala en General de su ficha.',
      'An athlete completed their assessment update. Review it in the Overview tab of their record.'
    ),
    PROTOCOL_REASSESSMENT_APPROVED: copy(
      'Tu entrenador aprobó la actualización de tu evaluación. Consulta sus indicaciones en tu panel.',
      'Your coach approved your assessment update. Check their instructions on your dashboard.'
    ),
    PROTOCOL_REASSESSMENT_UPDATED: copy(
      'Tu entrenador actualizó la solicitud de evaluación. Consulta sus indicaciones en tu panel.',
      'Your coach updated the assessment request. Check their instructions on your dashboard.'
    ),
    NUTRITION_BASE_READY: copy(
      'La evaluación aprobada ya puede convertirse en una propuesta semanal editable en Nutrición.',
      'The approved assessment can now become an editable weekly proposal in Nutrition.'
    ),
    NUTRITION_PROPOSAL: copy(
      'Hay una nueva revisión de la encuesta nutricional. La propuesta semanal aparece en la ficha del atleta.',
      'There is a new nutrition survey revision. The weekly proposal appears in the athlete’s record.'
    ),
    PROGRAM_UPDATED: copy('Tu programa fue actualizado. Revisa su estado y fechas.', 'Your program changed. Review its status and dates.'),
    ROUTINE_APPROVED: copy('Tu entrenador aprobó la rutina. Ya puedes revisarla.', 'Your coach approved the routine. You can now review it.'),
    NUTRITION_REVIEW: copy('Hay un plan nutricional listo para revisión.', 'A nutrition plan is ready for review.'),
    NUTRITION_UPDATED: copy('Tu plan nutricional seleccionado cambió.', 'Your selected nutrition plan changed.'),
    CHAT_MESSAGE: copy('Tienes un mensaje privado nuevo.', 'You have a new private message.'),
    NEW_ATHLETE: copy(
      'Se registr\u00f3 un atleta nuevo. Revisa el roster para consultar la informaci\u00f3n autorizada.',
      'A new athlete registered. Review the roster for authorized information.'
    ),
    ADMIN_REQUEST: copy(
      'Un coach envi\u00f3 una solicitud administrativa. Revisa la bandeja de gesti\u00f3n.',
      'A coach submitted an administrative request. Review the management inbox.'
    ),
    PROGRAM_ACTIVATED: copy(
      'Se actualiz\u00f3 el estado de un programa.',
      'A program status was updated.'
    ),
    PROGRAM_EXPIRING: copy(
      'Un programa requiere seguimiento de vencimiento.',
      'A program requires expiration follow-up.'
    ),
    ROUTINE_REVIEW: copy(
      'Hay una revisi\u00f3n operativa pendiente.',
      'There is an operational review pending.'
    ),
    ACCOUNT_SECURITY: copy(
      'Se registr\u00f3 un evento de seguridad de cuenta.',
      'An account security event was recorded.'
    ),
  };

  return messages[type] || fallback;
};
export default function NotificationCenter({
  showSystemActivity = false, className = '', onInboxChange = null, onNotificationOpen = null,
}) {
  const { locale } = useLocale();
  const { theme } = useTheme();
  const navigate = useNavigate();
  const copy = (es, en) => locale === 'en' ? en : es;
  const panelId = useId();
  const trigger = useRef(null), panel = useRef(null), alive = useRef(false), request = useRef(0), identity = useRef(null);
  const inboxCallback = useRef(onInboxChange);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [inbox, setInbox] = useState([]);
  const [systemActivity, setSystemActivity] = useState([]);
  const [currentUserId, setCurrentUserId] = useState(null);
  const [activeView, setActiveView] = useState('INBOX');
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [placement, setPlacement] = useState({ top:70, left:16, width:352, maxHeight:600 });
  const [pushStatus, setPushStatus] = useState({ supported:false, permission:'default', subscribed:false, vapidConfigured:false });
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMessage, setPushMessage] = useState(null);
  const unreadCount = useMemo(() => inbox.filter(item => !item.read).length, [inbox]);
  const readCount = useMemo(() => inbox.filter(item => item.read).length, [inbox]);
  useEffect(() => { inboxCallback.current = onInboxChange; }, [onInboxChange]);

  const loadNotifications = useCallback(async ({ quiet = false } = {}) => {
    const ticket = ++request.current;
    if (!quiet) setLoading(true);
    try {
      const sessionResult = await supabase.auth.getSession();
      if (sessionResult.error) throw sessionResult.error;
      if (!alive.current || ticket !== request.current) return;
      const userId = sessionResult.data.session?.user?.id || null;
      if (identity.current !== userId) {
        identity.current = userId;
        setInbox([]); setSystemActivity([]); setCurrentUserId(userId);
      }
      if (!userId) return;
      const columns = 'id, recipient_role, recipient_id, title, message, type, resource_type, resource_id, read, created_at';
      const own = await supabase.from('system_notifications').select(columns).eq('recipient_id',userId).order('created_at',{ascending:false}).limit(30);
      if (own.error) throw own.error;
      let observed = [];
      if (showSystemActivity) {
        const result = await supabase.from('system_notifications').select(columns).neq('recipient_id',userId).order('created_at',{ascending:false}).limit(12);
        if (result.error) throw result.error;
        observed = result.data || [];
      }
      if (!alive.current || ticket !== request.current) return;
      setInbox(own.data || []); setSystemActivity(observed); setLoadError(false);
    } catch (error) {
      console.error('Genesis notification center:', error);
      if (alive.current && ticket === request.current) setLoadError(true);
    } finally { if (alive.current && ticket === request.current) setLoading(false); }
  }, [showSystemActivity]);

  useEffect(() => {
    alive.current = true;
    const requests = request;
    queueMicrotask(() => { if (alive.current) void loadNotifications(); });
    const { data:{subscription} } = supabase.auth.onAuthStateChange(event => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') queueMicrotask(() => { if (alive.current) void loadNotifications(); });
    });
    return () => { alive.current = false; requests.current++; subscription.unsubscribe(); };
  }, [loadNotifications]);

  useEffect(() => {
    if (!currentUserId) return;
    const refresh = () => { if (document.visibilityState === 'visible') void loadNotifications({quiet:true}); };
    const channel = supabase.channel(`genesis-notifications:${currentUserId}`).on('postgres_changes', {
      event:'*',schema:'public',table:'system_notifications',filter:`recipient_id=eq.${currentUserId}`,
    }, payload => { refresh(); if (payload.eventType === 'INSERT') inboxCallback.current?.(); }).subscribe(status => { if (status === 'SUBSCRIBED') refresh(); });
    const timer = window.setInterval(refresh,30000);
    window.addEventListener('focus',refresh); document.addEventListener('visibilitychange',refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus',refresh); document.removeEventListener('visibilitychange',refresh); void supabase.removeChannel(channel); };
  }, [currentUserId,loadNotifications]);

  const loadPushStatus = useCallback(async () => {
    try { const status = await getGenesisPushStatus(); if (alive.current) setPushStatus(status); }
    catch (error) { console.error('Genesis push status:',error); }
  }, []);
  useEffect(() => { if (currentUserId) queueMicrotask(() => { if (alive.current) void loadPushStatus(); }); }, [currentUserId,loadPushStatus]);

  const positionPanel = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(384,window.innerWidth-24);
    const top = Math.max(8,Math.min(rect.bottom+10,window.innerHeight-160));
    setPlacement({top,left:Math.max(12,Math.min(rect.right-width,window.innerWidth-width-12)),width,maxHeight:Math.max(130,window.innerHeight-top-12)});
  }, []);
  const closeCenter = useCallback((restoreFocus = false) => { setIsOpen(false); if (restoreFocus) trigger.current?.focus(); }, []);
  useEffect(() => {
    if (!isOpen) return;
    panel.current?.focus();
    const outside = event => { if (!panel.current?.contains(event.target) && !trigger.current?.contains(event.target)) closeCenter(); };
    const escape = event => { if (event.key === 'Escape') closeCenter(true); };
    window.addEventListener('resize',positionPanel); window.addEventListener('scroll',positionPanel,true);
    document.addEventListener('pointerdown',outside); document.addEventListener('keydown',escape);
    return () => { window.removeEventListener('resize',positionPanel); window.removeEventListener('scroll',positionPanel,true); document.removeEventListener('pointerdown',outside); document.removeEventListener('keydown',escape); };
  }, [isOpen,closeCenter,positionPanel]);
  const openCenter = () => {
    if (isOpen) return closeCenter();
    positionPanel(); setIsOpen(true); setActionError(false); void loadNotifications(); void loadPushStatus();
  };

  const updateRead = async (notification = null) => {
    const userId = identity.current;
    if (!userId) return;
    try {
      let query = supabase.from('system_notifications').update({read:true}).eq('recipient_id',userId);
      query = notification ? query.eq('id',notification.id) : query.or('read.eq.false,read.is.null');
      const result = await query.select('id');
      if (result.error) throw result.error;
      if (alive.current && identity.current === userId) {
        const ids = new Set((result.data || []).map(item=>item.id));
        setInbox(items=>items.map(item=>ids.has(item.id)?{...item,read:true}:item));
        if (!ids.size) void loadNotifications({quiet:true});
      }
    } catch (error) { console.error('Genesis notification read:',error); if (alive.current) setActionError(true); }
  };
  const clearReadNotifications = async () => {
    if (!currentUserId || actionBusy || !window.confirm(copy('¿Eliminar las alertas leídas de tu bandeja?','Remove read alerts from your inbox?'))) return;
    setActionBusy(true); setActionError(false);
    try {
      const result = await supabase.from('system_notifications').delete().eq('recipient_id',currentUserId).eq('read',true).select('id');
      if (result.error) throw result.error;
      if (alive.current) { const ids = new Set((result.data || []).map(item=>item.id)); setInbox(items=>items.filter(item=>!ids.has(item.id))); }
    } catch (error) { console.error('Genesis notification clear:',error); if (alive.current) setActionError(true); }
    finally { if (alive.current) setActionBusy(false); }
  };
  const openNotification = notification => {
    if (activeView !== 'INBOX' || notification.recipient_id !== currentUserId) return;
    if (!notification.read) void updateRead(notification);
    closeCenter();
    if (onNotificationOpen) onNotificationOpen(notification);
    else { const target = notificationTarget(notification); if (target) navigate(target); }
  };
  const getPushFailureMessage = (code) => {
    const messages = {
      PUSH_UNSUPPORTED: copy(
        'Este navegador o dispositivo no admite Web Push.',
        'This browser or device does not support Web Push.'
      ),
      VAPID_PUBLIC_KEY_NOT_CONFIGURED: copy(
        'Push todavía no está configurado para este entorno.',
        'Push is not configured for this environment yet.'
      ),
      PERMISSION_DENIED: copy(
        'Las notificaciones están bloqueadas en el navegador. Puedes habilitarlas desde los permisos del sitio.',
        'Notifications are blocked in the browser. You can enable them from the site permissions.'
      ),
      PERMISSION_NOT_GRANTED: copy(
        'No se concedió permiso para las notificaciones.',
        'Notification permission was not granted.'
      ),
      ACCOUNT_NOT_ACTIVE: copy(
        'Tu cuenta debe estar activa para registrar este dispositivo.',
        'Your account must be active to register this device.'
      ),
      SUBSCRIPTION_OWNERSHIP_CONFLICT: copy(
        'Este navegador tiene una suscripción Push vinculada a otra identidad Genesis.',
        'This browser has a Push subscription linked to another Genesis identity.'
      ),
      PUSH_UNREGISTER_FAILED: copy(
        'Genesis no pudo desregistrar este dispositivo.',
        'Genesis could not unregister this device.'
      ),
      PUSH_UNREGISTER_DENIED: copy(
        'Genesis rechazó la solicitud de desregistro Push.',
        'Genesis rejected the Push unregister request.'
      ),
      BROWSER_UNSUBSCRIBE_FAILED: copy(
        'El navegador no pudo eliminar completamente la suscripción Push.',
        'The browser could not fully remove the Push subscription.'
      ),
      PUSH_REGISTRATION_FAILED: copy(
        'Genesis no pudo registrar este dispositivo para Push.',
        'Genesis could not register this device for Push.'
      ),
    };

    return (
      messages[code] ||
      copy(
        'No fue posible cambiar la configuración Push.',
        'The Push setting could not be changed.'
      )
    );
  };


  const handlePushToggle = async () => {
    if (pushBusy || !currentUserId) return;
    setPushBusy(true); setPushMessage(null);
    const disabling = pushStatus.subscribed;
    try {
      const result = disabling ? await disableGenesisPush() : await enableGenesisPush();
      setPushMessage(result?.ok ? (disabling ? copy('Push desactivado en este navegador.','Push disabled in this browser.') : copy('Dispositivo registrado para Push.','Device registered for Push.')) : getPushFailureMessage(result?.code));
      await loadPushStatus();
    } catch (error) { console.error('Genesis push toggle:',error); setPushMessage(copy('No se pudo actualizar Push. Intenta de nuevo.','Could not update Push. Please retry.')); }
    finally { if (alive.current) setPushBusy(false); }
  };
  const pushText = !pushStatus.supported ? copy('Este navegador no admite avisos del dispositivo. Las alertas de la app siguen disponibles.','Device notifications are unavailable here. In-app alerts remain available.') : !pushStatus.vapidConfigured ? copy('Avisos del dispositivo pendientes de configuración.','Device notifications await configuration.') : pushStatus.permission === 'denied' ? copy('Permiso bloqueado. Habilita las notificaciones en los ajustes de este sitio.','Permission blocked. Enable notifications in this site’s settings.') : pushStatus.subscribed ? copy('Este navegador tiene una suscripción Push.','This browser has a Push subscription.') : copy('Activa Push y acepta el permiso para recibir avisos fuera de la app.','Enable Push and allow notifications to receive alerts outside the app.');
  const pushDisabled = pushBusy || !currentUserId || !pushStatus.supported || !pushStatus.vapidConfigured || (pushStatus.permission==='denied'&&!pushStatus.subscribed);
  const visible = activeView==='SYSTEM'?systemActivity:inbox;
  const panelStyle = { ...placement,backgroundColor:theme.cardColor,color:theme.textColor,borderColor:theme.borderColor,
    '--genesis-accent':theme.brandColor,'--genesis-text':theme.textColor,'--genesis-muted':theme.themeId==='light'?'#525252':'#a3a3a3','--genesis-border':theme.borderColor,
    '--genesis-accent-ink':theme.brandColor==='#2563eb'?'#fff':'#080a0b' };
  return <div className={'relative '+className}>
    <button ref={trigger} type="button" onClick={openCenter} aria-label={copy('Abrir notificaciones','Open notifications')} aria-expanded={isOpen} aria-controls={panelId} aria-haspopup="dialog"
      className="genesis-notification-trigger" title={copy('Notificaciones','Notifications')}>
      {unreadCount ? <BellRing size={18} style={{color:theme.brandColor}}/> : <Bell size={18}/>}
      {unreadCount>0 && <span className="genesis-notification-badge" aria-label={`${unreadCount} ${copy('sin leer','unread')}`}>{unreadCount>9?'9+':unreadCount}</span>}
    </button>
    {isOpen && createPortal(<section ref={panel} id={panelId} role="dialog" aria-modal="false" tabIndex={-1} aria-label={copy('Centro de notificaciones','Notification center')} className="genesis-notification-panel" style={panelStyle}>
      <header className="genesis-notification-header"><div><h2>{copy('Notificaciones','Notifications')}</h2><p>{copy('Tu actividad y próximos pasos','Your activity and next steps')}</p></div>
        <button type="button" onClick={()=>closeCenter(true)} aria-label={copy('Cerrar notificaciones','Close notifications')}><X size={18}/></button>
      </header>
      <div className="genesis-notification-push"><div><strong>{copy('Avisos en este dispositivo','Device alerts')}</strong><p>{pushText}</p></div>
        <button type="button" disabled={pushDisabled} onClick={handlePushToggle}>{pushBusy?copy('Procesando…','Working…'):pushStatus.subscribed?copy('Desactivar','Disable'):copy('Activar','Enable')}</button>
        {pushMessage && <p role="status" className="genesis-notification-feedback">{pushMessage}</p>}
      </div>
      {showSystemActivity && <nav className="genesis-notification-tabs" aria-label={copy('Tipo de bandeja','Inbox type')}>
        <button type="button" onClick={()=>setActiveView('INBOX')} aria-pressed={activeView==='INBOX'}><Inbox size={13}/>{copy('Mi bandeja','My inbox')}</button>
        <button type="button" onClick={()=>setActiveView('SYSTEM')} aria-pressed={activeView==='SYSTEM'}><Radio size={13}/>{copy('Actividad','Activity')}</button>
      </nav>}
      <div className="genesis-notification-tools"><button type="button" onClick={()=>void loadNotifications()} disabled={loading}><RefreshCw size={13}/>{copy('Actualizar','Refresh')}</button>
        {activeView==='INBOX' && unreadCount>0 && <button type="button" onClick={()=>void updateRead()}><CheckCheck size={13}/>{copy('Marcar leídas','Mark read')}</button>}
        {activeView==='INBOX' && readCount>0 && <button type="button" disabled={actionBusy} onClick={clearReadNotifications}><Trash2 size={13}/>{copy('Limpiar leídas','Clear read')}</button>}
      </div>
      {(loadError||actionError) && <p role="alert" className="genesis-notification-error">{loadError?copy('No se pudo actualizar la bandeja. Conservamos los últimos avisos; pulsa Actualizar para reintentar.','Could not refresh. The last alerts are retained; select Refresh to retry.'):copy('No se pudo confirmar el cambio. Vuelve a intentarlo.','Could not confirm the change. Please retry.')}</p>}
      <div className="genesis-notification-items" aria-busy={loading}>
        {loading ? <p className="genesis-notification-empty" role="status">{copy('Cargando alertas…','Loading alerts…')}</p> : !visible.length ? (!loadError && <p className="genesis-notification-empty">{copy('No tienes avisos en esta bandeja.','No alerts in this inbox.')}</p>) : visible.map(notification =>
          <button type="button" key={notification.id} onClick={()=>openNotification(notification)} className="genesis-notification-item" data-unread={activeView==='INBOX'&&!notification.read} disabled={activeView==='SYSTEM'}>
            <Circle size={8} fill="currentColor" aria-hidden="true"/>
            <span><span className="genesis-notification-item__title">{notificationTypeLabel(notification.type,copy)}</span>
              <span className="genesis-notification-item__message">{locale!=='en'&&activeView==='INBOX'&&notification.message?notification.message:notificationMessage(notification.type,copy,notification.message)}</span>
              <span className="genesis-notification-item__date">{formatNotificationDate(notification.created_at,locale)}</span>
            </span>
          </button>)}
      </div>
    </section>,document.body)}
  </div>;
}
