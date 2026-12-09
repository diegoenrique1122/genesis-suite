import { uiText } from '../i18n/interfaceText.js';
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { supabase } from '../supabaseClient';
import { useTheme } from '../contexts/ThemeContext';
import { useLocale } from '../contexts/LocaleContext';
import {
  ArrowLeft, Send, Globe, MessageSquare,
  Loader2, User, Users, Trash2, Ban, AlertTriangle, X
} from 'lucide-react';
import { describeMutationResult, parseChatTriageState } from '../utils/coachTriage.js';
import { clarificationPrefill } from '../utils/programDrafts.js';
import { createTriageService, newRequestId, toTriageError, triageErrorMessage } from '../services/triageService.js';
import { BootTask } from '../components/session/BootIndicator.jsx';

const CHAT_COPY = {
  es: { back: 'Volver', global: 'Muro global', coaches: 'Sala de coaches', direct: 'Directo 1 a 1', directory: 'Directorio', quiet: 'Canal en silencio', banned: 'Has sido bloqueado de la red de comunicaciones.', connecting: 'Conectando canal seguro...', directPlaceholder: 'Enviar mensaje directo...', publish: 'Publicar mensaje...', selectContact: 'Selecciona un contacto.', sendError: 'Error enviando mensaje: ', deleteTitle: 'Eliminar mensaje', banTitle: 'Bloquear usuario', deleteConfirm: 'Eliminar este mensaje permanentemente de la red?', deleteError: 'Error eliminando: ', banError: 'Error bloqueando: ', adminMode: 'MODO ADMIN',
    triageBanner: (name) => `Borrador preparado desde «Hoy» para ${name}. Revísalo y edítalo: no se envía nada hasta que lo confirmes.`,
    triageDiscard: 'Descartar borrador', triageNotAssigned: 'Ese atleta ya no está asignado a ti: no se preparó ningún mensaje.',
    confirmTitle: 'Confirmar envío', confirmText: (name) => `Vas a enviar este mensaje a ${name}:`, checking: 'Comprobando la tarjeta de «Hoy»…',
    confirmChanged: 'La tarjeta de «Hoy» cambió o ya no está pendiente. Puedes enviar el mensaje igualmente, pero la tarjeta no se marcará.',
    confirmCheckFailed: 'No se pudo comprobar la tarjeta de «Hoy». Puedes enviar el mensaje sin marcarla o seguir editando.',
    confirmSend: 'Enviar', confirmSendUnmarked: 'Enviar sin marcar la tarjeta', keepEditing: 'Seguir editando',
    sent: 'Mensaje enviado.', sentNotMarked: 'Mensaje enviado. La tarjeta no se marcó:', sentUnmarked: 'Mensaje enviado. La tarjeta de «Hoy» no se marcó porque había cambiado.',
    markRetry: 'Reintentar marcar la tarjeta', dismissNotice: 'Cerrar aviso', sending: 'Enviando…' },
  en: { back: 'Back', global: 'Global wall', coaches: 'Coaches room', direct: 'Direct 1 to 1', directory: 'Directory', quiet: 'Channel is quiet', banned: 'You have been blocked from the communications network.', connecting: 'Connecting secure channel...', directPlaceholder: 'Send direct message...', publish: 'Post message...', selectContact: 'Select a contact.', sendError: 'Message send error: ', deleteTitle: 'Delete message', banTitle: 'Block user', deleteConfirm: 'Permanently delete this message from the network?', deleteError: 'Delete error: ', banError: 'Block error: ', adminMode: 'ADMIN MODE',
    triageBanner: (name) => `Draft prepared from “Today” for ${name}. Review and edit it: nothing is sent until you confirm.`,
    triageDiscard: 'Discard draft', triageNotAssigned: 'That athlete is no longer assigned to you: no message was prepared.',
    confirmTitle: 'Confirm sending', confirmText: (name) => `You are about to send this message to ${name}:`, checking: 'Checking the “Today” card…',
    confirmChanged: 'The “Today” card changed or is no longer open. You can still send the message, but the card will not be marked.',
    confirmCheckFailed: 'The “Today” card could not be checked. You can send the message without marking it, or keep editing.',
    confirmSend: 'Send', confirmSendUnmarked: 'Send without marking the card', keepEditing: 'Keep editing',
    sent: 'Message sent.', sentNotMarked: 'Message sent. The card was not marked:', sentUnmarked: 'Message sent. The “Today” card was not marked because it had changed.',
    markRetry: 'Retry marking the card', dismissNotice: 'Close notice', sending: 'Sending…' },
};

const buildGenesisChatTopic = (channelType, userId, recipientId = null) => {
  if (channelType === 'GLOBAL_WALL') return 'genesis:global';
  if (channelType === 'COACHES_ROOM') return 'genesis:coaches';

  if (channelType === 'PRIVATE' && userId && recipientId && userId !== recipientId) {
    const [a, b] = [userId, recipientId].sort();
    return `genesis:private:${a}:${b}`;
  }

  return null;
};

export default function Chat({ embedded = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme } = useTheme();
  const { locale } = useLocale();
  const text = CHAT_COPY[locale] || CHAT_COPY.es;

  // F4 · Borrador preparado desde la bandeja «Hoy»: se valida una sola vez al abrir. Nunca se envía solo.
  const [incomingTriage] = useState(() => (embedded ? null : parseChatTriageState(location.state)));
  // F7.1 · Enlace directo a la conversación con un atleta (/chat?con=<user_id>, p. ej. desde la paleta). Solo interfaz: se
  // acepta únicamente si ese usuario está entre los contactos que el chat ya carga para este coach (lista sujeta a RLS).
  const [incomingContact] = useState(() => {
    if (embedded) return null;
    const value = new URLSearchParams(location.search).get('con');
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(value || '')) ? value : null;
  });
  // F7.6 · «Pedir aclaración» desde un borrador del programa (/chat?con=<user_id>&aclarar=nutrition|training): misma
  // conversación directa con un borrador EDITABLE en el campo de texto. Nunca se envía solo.
  const [incomingClarify] = useState(() => {
    if (embedded) return null;
    const value = new URLSearchParams(location.search).get('aclarar');
    return value === 'nutrition' || value === 'training' ? { service: value === 'nutrition' ? 'NUTRITION' : 'TRAINING', locale } : null;
  });
  const [triageDraft, setTriageDraft] = useState(null);
  const [triageNotice, setTriageNotice] = useState(null);
  const [confirmStep, setConfirmStep] = useState(null);
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const triageService = useMemo(() => createTriageService(supabase), []);

  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState(null);

  // Canales: 'GLOBAL_WALL' | 'COACHES_ROOM' | 'PRIVATE'
  // PRIVATE es el fallback seguro para cuentas sin acceso a comunidad.
  const [activeTab, setActiveTab] = useState('PRIVATE');
  const [messages, setMessages] = useState([]);
  const [newMessage, setNewMessage] = useState('');
  const [isBanned, setIsBanned] = useState(false);
  const [realtimeReady, setRealtimeReady] = useState(false);

  const [contactList, setContactList] = useState([]);
  const [selectedContactId, setSelectedContactId] = useState(null);

  const messagesEndRef = useRef(null);
  const chatSubscriptionRef = useRef(null);

  const appendMessage = (message) => {
    if (!message?.id) return;

    setMessages((curr) => {
      if (curr.some((item) => item.id === message.id)) return curr;
      return [...curr, message];
    });
  };

  const initChat = useCallback(async () => {
    let triageTarget = null;
    let directContact = null;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session) return navigate('/');

      const userId = session.user.id;
      const { data: masterUser, error: masterError } = await supabase
        .from('users_master')
        .select('role, is_chat_banned')
        .eq('id', userId)
        .single();

      if (masterError || !masterUser) {
        throw masterError || new Error('No se encontró la identidad Genesis.');
      }

      setIsBanned(Boolean(masterUser.is_chat_banned));

      const pInfo = {
        userId,
        role: masterUser.role,
        plan: null,
        canUseGlobal: false,
        canUseCoachesRoom: false,
      };

      if (masterUser.role === 'SUPER_ADMIN') {
        pInfo.plan = 'ELITE';
        pInfo.canUseGlobal = true;
        pInfo.canUseCoachesRoom = true;

        const { data: allCoaches, error: coachesError } = await supabase
          .from('coaches_profile')
          .select('user_id, full_name, b2b_plan');

        if (coachesError) throw coachesError;

        const mapped = (allCoaches || [])
          .filter((c) => c.user_id)
          .map((c) => ({
            id: c.user_id,
            name: c.full_name || 'Coach',
            label: `Coach ${c.b2b_plan || ''}`.trim(),
          }));

        setContactList(mapped);
        setSelectedContactId(mapped[0]?.id || null);
      } else if (masterUser.role === 'ATHLETE') {
        const { data: ath, error: athleteError } = await supabase
          .from('athletes_profile')
          .select('id, full_name, coach_id, b2c_plan')
          .eq('user_id', userId)
          .single();

        if (athleteError || !ath) {
          throw athleteError || new Error('No se encontró el perfil del atleta.');
        }

        pInfo.plan = ath.b2c_plan;
        pInfo.canUseGlobal = ath.b2c_plan === 'ELITE';

        if (ath.coach_id) {
          const { data: coa, error: coachError } = await supabase
            .from('coaches_profile')
            .select('user_id, full_name')
            .eq('id', ath.coach_id)
            .maybeSingle();

          if (coachError) throw coachError;

          if (coa?.user_id) {
            setContactList([
              {
                id: coa.user_id,
                name: coa.full_name || 'Coach',
                label: 'Tu Coach',
              },
            ]);
            setSelectedContactId(coa.user_id);
          } else {
            setContactList([]);
            setSelectedContactId(null);
          }
        } else {
          setContactList([]);
          setSelectedContactId(null);
        }
      } else if (masterUser.role === 'COACH') {
        const { data: coa, error: coachError } = await supabase
          .from('coaches_profile')
          .select('id, full_name, b2b_plan')
          .eq('user_id', userId)
          .single();

        if (coachError || !coa) {
          throw coachError || new Error('No se encontró el perfil del Coach.');
        }

        pInfo.plan = coa.b2b_plan;
        pInfo.canUseGlobal = coa.b2b_plan === 'ELITE';
        pInfo.canUseCoachesRoom = coa.b2b_plan === 'ELITE';

        const { data: aths, error: athletesError } = await supabase
          .from('athletes_profile')
          .select('user_id, full_name, b2c_plan')
          .eq('coach_id', coa.id);

        if (athletesError) throw athletesError;

        const mapped = (aths || [])
          .filter((a) => a.user_id)
          .map((a) => ({
            id: a.user_id,
            name: a.full_name || 'Atleta',
            label: a.b2c_plan || 'Atleta',
          }));

        const { data: adminData, error: adminError } = await supabase
          .from('users_master')
          .select('id')
          .eq('role', 'SUPER_ADMIN')
          .limit(1);

        if (adminError) throw adminError;

        if (adminData?.[0]?.id) {
          mapped.unshift({
            id: adminData[0].id,
            name: 'Soporte (Súper Admin)',
            label: 'Administración Global',
          });
        }

        // Revalidación del destinatario: solo un atleta asignado HOY a este coach (la lista sale de RLS, no del navegador).
        if (incomingTriage) {
          if (mapped.some((contact) => contact.id === incomingTriage.athleteUserId)) triageTarget = incomingTriage;
          else setTriageNotice({ tone: 'warn', code: 'NOT_ASSIGNED' });
        }
        if (!triageTarget && incomingContact && mapped.some((contact) => contact.id === incomingContact)) directContact = incomingContact;
        setContactList(mapped);
        setSelectedContactId(triageTarget ? triageTarget.athleteUserId : directContact || mapped[0]?.id || null);
        if (triageTarget?.mutation) {
          setTriageDraft(triageTarget);
          setNewMessage(triageTarget.prefill);
        } else if (directContact && incomingClarify) {
          const contact = mapped.find((item) => item.id === directContact);
          setNewMessage(clarificationPrefill(incomingClarify.service, contact?.name || '', incomingClarify.locale));
        }
      } else {
        throw new Error('Rol no autorizado para Genesis Network.');
      }

      setProfile(pInfo);
      setActiveTab(triageTarget || directContact ? 'PRIVATE' : pInfo.canUseGlobal ? 'GLOBAL_WALL' : 'PRIVATE');
    } catch (err) {
      console.error('Error iniciando chat:', err);
    } finally {
      setLoading(false);
    }
  }, [navigate, incomingTriage, incomingContact, incomingClarify]);

  // El borrador se consume una vez: recargar la página no lo vuelve a preparar.
  useEffect(() => {
    if (!incomingTriage) return;
    const current = window.history.state;
    if (current && typeof current === 'object' && current.usr) window.history.replaceState({ ...current, usr: null }, '');
  }, [incomingTriage]);

  const fetchMessages = useCallback(async (isCurrent = () => true) => {
    if (!profile) return;

    if (activeTab === 'GLOBAL_WALL' && !profile.canUseGlobal) {
      setMessages([]);
      return;
    }

    if (activeTab === 'COACHES_ROOM' && !profile.canUseCoachesRoom) {
      setMessages([]);
      return;
    }

    if (activeTab === 'PRIVATE' && !selectedContactId) {
      setMessages([]);
      return;
    }

    let query = supabase
      .from('chat_messages')
      .select('*')
      .order('created_at', { ascending: true });

    if (activeTab === 'GLOBAL_WALL') {
      query = query.eq('channel_type', 'GLOBAL_WALL');
    } else if (activeTab === 'COACHES_ROOM') {
      query = query.eq('channel_type', 'COACHES_ROOM');
    } else if (activeTab === 'PRIVATE') {
      query = query
        .eq('channel_type', 'PRIVATE')
        .or(
          `and(sender_id.eq.${profile.userId},recipient_id.eq.${selectedContactId}),and(sender_id.eq.${selectedContactId},recipient_id.eq.${profile.userId})`
        );
    }

    const { data, error } = await query;

    if (error) {
      console.error('Genesis chat read error:', error);
      setMessages([]);
      return;
    }

    if (isCurrent()) setMessages(data || []);
  }, [profile, activeTab, selectedContactId]);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => { if (!cancelled) void initChat(); });

    return () => {
      cancelled = true;
      if (chatSubscriptionRef.current) {
        supabase.removeChannel(chatSubscriptionRef.current);
        chatSubscriptionRef.current = null;
      }
    };
  }, [initChat]);

  useEffect(() => {
    if (!profile) return undefined;

    if (activeTab === 'GLOBAL_WALL' && !profile.canUseGlobal) {
      queueMicrotask(() => { setMessages([]); setRealtimeReady(false); });
      return undefined;
    }

    if (activeTab === 'COACHES_ROOM' && !profile.canUseCoachesRoom) {
      queueMicrotask(() => { setMessages([]); setRealtimeReady(false); });
      return undefined;
    }

    if (activeTab === 'PRIVATE' && !selectedContactId) {
      queueMicrotask(() => { setMessages([]); setRealtimeReady(false); });
      return undefined;
    }

    const topic = buildGenesisChatTopic(
      activeTab,
      profile.userId,
      activeTab === 'PRIVATE' ? selectedContactId : null
    );

    if (!topic) {
      queueMicrotask(() => setRealtimeReady(false));
      return undefined;
    }

    let cancelled = false;

    queueMicrotask(() => { if (!cancelled) { setRealtimeReady(false); void fetchMessages(() => !cancelled); } });

    if (chatSubscriptionRef.current) {
      supabase.removeChannel(chatSubscriptionRef.current);
      chatSubscriptionRef.current = null;
    }

    const connect = async () => {
      try {
        await supabase.realtime.setAuth();

        if (cancelled) return;

        const channel = supabase
          .channel(topic, {
            config: { private: true },
          })
          .on(
            'broadcast',
            { event: 'INSERT' },
            ({ payload }) => {
              const newMsg = payload?.record;
              appendMessage(newMsg);
            }
          )
          .on(
            'broadcast',
            { event: 'DELETE' },
            ({ payload }) => {
              const deletedMsg = payload?.old_record;

              if (!deletedMsg?.id) return;

              setMessages((curr) =>
                curr.filter((message) => message.id !== deletedMsg.id)
              );
            }
          )
          .subscribe((status, error) => {
            if (cancelled) return;

            if (status === 'SUBSCRIBED') {
              setRealtimeReady(true);

              // Cierra la pequeña ventana entre el SELECT inicial y el join del WebSocket.
              void fetchMessages(() => !cancelled);
              return;
            }

            if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
              setRealtimeReady(false);
              console.error('Genesis chat realtime:', status, error);
              return;
            }

            if (status === 'CLOSED') {
              setRealtimeReady(false);
            }
          });

        chatSubscriptionRef.current = channel;
      } catch (error) {
        if (!cancelled) {
          setRealtimeReady(false);
          console.error('Genesis chat realtime auth:', error);
        }
      }
    };

    connect();

    return () => {
      cancelled = true;
      setRealtimeReady(false);

      const channel = chatSubscriptionRef.current;

      if (channel) {
        supabase.removeChannel(channel);
        if (chatSubscriptionRef.current === channel) {
          chatSubscriptionRef.current = null;
        }
      }
    };
  }, [activeTab, selectedContactId, profile, fetchMessages]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);



  const triageActive = Boolean(triageDraft) && profile?.role === 'COACH' && activeTab === 'PRIVATE'
    && selectedContactId === triageDraft?.athleteUserId;

  // Cambiar de conversación o de canal suelta el borrador de «Hoy» (y su texto, si no se editó): nunca se envía a otra persona.
  const detachTriage = (nextContactId = null, nextTab = 'PRIVATE') => {
    if (!triageDraft) return;
    if (nextTab === 'PRIVATE' && nextContactId === triageDraft.athleteUserId) return;
    if (newMessage === triageDraft.prefill) setNewMessage('');
    setTriageDraft(null);
    setConfirmStep(null);
  };
  const selectContact = (contactId) => {
    detachTriage(contactId, 'PRIVATE');
    setSelectedContactId(contactId);
  };
  const selectTab = (tab) => {
    detachTriage(selectedContactId, tab);
    setActiveTab(tab);
  };

  // Marca la tarjeta DESPUÉS de un envío correcto. Un reintento tras un fallo de red reutiliza el mismo request_id.
  const markTriage = async (triage, requestId) => {
    const card = { key: triage.cardKey, stamp: triage.stamp, revision: triage.revision, athlete: { id: triage.athleteId } };
    try {
      const result = await triageService.decide(triage.mutation, card, { requestId, reason: triage.reason });
      setTriageNotice({ tone: result.ok ? 'ok' : 'warn', code: result.ok ? 'SENT_MARKED' : 'SENT_NOT_MARKED', result, action: triage.mutation });
    } catch (error) {
      const failure = toTriageError(error);
      setTriageNotice({ tone: 'error', code: 'MARK_FAILED', error: failure, retry: failure.retryable ? () => markTriage(triage, requestId) : null });
    }
  };

  const deliver = async (message, triage = null) => {
    if (sendingRef.current) return false;
    if (activeTab === 'GLOBAL_WALL' && !profile.canUseGlobal) return false;
    if (activeTab === 'COACHES_ROOM' && !profile.canUseCoachesRoom) return false;

    const payload = {
      channel_type: activeTab,
      message,
    };

    if (activeTab === 'PRIVATE') {
      if (!selectedContactId) {
        alert(text.selectContact);
        return false;
      }

      payload.recipient_id = selectedContactId;
    }

    sendingRef.current = true;
    setSending(true);
    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert(payload)
        .select()
        .single();

      if (error) throw error;

      // El emisor no depende del viaje DB -> Broadcast -> Browser.
      // La fila devuelta ya contiene la identidad canónica impuesta por PostgreSQL.
      appendMessage(data);
      setNewMessage('');
    } catch (err) {
      console.error('Genesis chat send error:', err);
      alert(text.sendError + err.message);
      return false;
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
    if (triage) await markTriage(triage, newRequestId());
    return true;
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();

    const message = newMessage.trim();
    if (!message || !profile || isBanned || !realtimeReady || sendingRef.current) return;

    if (!triageActive) {
      await deliver(message);
      return;
    }
    // Borrador de «Hoy»: confirmación explícita tras revalidar la tarjeta con los permisos de AHORA.
    setConfirmStep({ phase: 'checking' });
    let check;
    try {
      check = await triageService.revalidate({ athleteId: triageDraft.athleteId, cardKey: triageDraft.cardKey,
        stamp: triageDraft.stamp, state: triageDraft.state });
    } catch {
      check = { status: 'ERROR', card: null };
    }
    setConfirmStep({ phase: 'ready', status: check.status, card: check.card });
  };

  const confirmSend = async () => {
    const step = confirmStep;
    const draft = triageDraft;
    if (!step || step.phase !== 'ready' || !draft) return;
    const message = newMessage.trim();
    if (!message) return;
    setConfirmStep(null);
    const triage = step.status === 'VALID' && step.card
      ? { ...draft, stamp: step.card.stamp, revision: step.card.revision }
      : null;
    const sent = await deliver(message, triage);
    if (!sent) return;
    setTriageDraft(null);
    if (!triage) setTriageNotice({ tone: 'warn', code: 'SENT_UNMARKED' });
  };

  const discardTriageDraft = () => {
    if (triageDraft && newMessage === triageDraft.prefill) setNewMessage('');
    setTriageDraft(null);
    setConfirmStep(null);
  };

  const triageNoticeText = (() => {
    if (!triageNotice) return null;
    switch (triageNotice.code) {
      case 'NOT_ASSIGNED': return text.triageNotAssigned;
      case 'SENT_MARKED': return `${text.sent} ${describeMutationResult(triageNotice.result, locale, { action: triageNotice.action })}`;
      case 'SENT_NOT_MARKED': return `${text.sentNotMarked} ${describeMutationResult(triageNotice.result, locale)}`;
      case 'SENT_UNMARKED': return text.sentUnmarked;
      case 'MARK_FAILED': return `${text.sentNotMarked} ${triageErrorMessage(triageNotice.error, locale)}`;
      default: return null;
    }
  })();

  const handleDeleteMessage = async (msgId) => {
    if (!window.confirm(text.deleteConfirm)) return;

    try {
      const { error } = await supabase
        .from('chat_messages')
        .delete()
        .eq('id', msgId);

      if (error) throw error;

      // Respuesta inmediata para el moderador; Broadcast elimina en los demás clientes.
      setMessages((curr) => curr.filter((message) => message.id !== msgId));
    } catch (err) {
      alert(text.deleteError + err.message);
    }
  };

  const handleBanUser = async (userId, userName) => {
    if (
      !window.confirm(
        [uiText("🚫 ¿Bloquear a ", locale), (userName), uiText(" de la red de comunicaciones? No podrá enviar más mensajes.", locale)].join('')
      )
    ) return;

    try {
      const { error } = await supabase
        .from('users_master')
        .update({ is_chat_banned: true })
        .eq('id', userId);

      if (error) throw error;
      alert(`✅ ${userName} ha sido silenciado/bloqueado del chat.`);
    } catch (err) {
      alert(text.banError + err.message);
    }
  };

  const handleBackNavigation = () => {
    if (profile?.role === 'SUPER_ADMIN') navigate('/super-admin');
    else if (profile?.role === 'COACH') navigate('/coach');
    else navigate('/client');
  };

  if (loading) return <BootTask name="chat" />;

  const brand = theme?.brandColor || '#dfff00';
  const isGodMode = profile?.role === 'SUPER_ADMIN';

  return (
    <div className={`min-h-screen bg-[#0a0a0a] text-white font-sans flex flex-col relative overflow-hidden ${embedded ? 'genesis-chat-embedded' : ''}`}>
      <div
        className="absolute top-0 right-0 w-96 h-96 opacity-10 pointer-events-none rounded-full blur-3xl"
        style={{ backgroundColor: brand }}
      />

      <nav hidden={embedded} className="border-b border-neutral-800 bg-[#0a0a0a]/90 backdrop-blur-md sticky top-0 z-30 shrink-0">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <button
            onClick={handleBackNavigation}
            className="flex items-center gap-2 text-neutral-400 hover:text-white transition-colors text-[10px] font-black uppercase tracking-widest"
          >
            <ArrowLeft size={16} /> {text.back}
          </button>

          <div className="flex items-center gap-2">
            {theme?.showPlatformSignature !== false && <img src="/genesis-transformation.svg" alt="" className="w-7 h-7" />}
            <span className="text-xs font-black uppercase tracking-widest text-neutral-200">
              {theme?.coachBrandName || uiText("Genesis Network", locale)}
              {isGodMode && (
                <span className="text-blue-500 ml-1">({text.adminMode})</span>
              )}
            </span>
          </div>
        </div>
      </nav>

      <div className="max-w-5xl mx-auto w-full px-4 mt-4 shrink-0 z-10">
        <div className="flex bg-neutral-900 border border-neutral-800 rounded-2xl p-1 max-w-lg mx-auto">
          {profile?.canUseGlobal && (
            <button
              onClick={() => selectTab('GLOBAL_WALL')}
              className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${
                activeTab === 'GLOBAL_WALL'
                  ? 'bg-white text-black shadow-lg'
                  : 'text-neutral-500 hover:text-white'
              }`}
            >
              <Globe size={14} /> {text.global}
            </button>
          )}

          {profile?.canUseCoachesRoom && (
            <button
              onClick={() => selectTab('COACHES_ROOM')}
              className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${
                activeTab === 'COACHES_ROOM'
                  ? 'bg-amber-500 text-black shadow-lg'
                  : 'text-neutral-500 hover:text-amber-400'
              }`}
            >
              <Users size={14} /> {text.coaches}
            </button>
          )}

          <button
            onClick={() => selectTab('PRIVATE')}
            className={`flex-1 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest flex items-center justify-center gap-2 transition-all ${
              activeTab === 'PRIVATE'
                ? 'bg-white text-black shadow-lg'
                : 'text-neutral-500 hover:text-white'
            }`}
          >
            <MessageSquare size={14} /> {text.direct}
          </button>
        </div>
      </div>

      <main className="flex-1 max-w-5xl mx-auto w-full flex flex-col md:flex-row gap-4 p-4 z-10 min-h-0">
        {activeTab === 'PRIVATE' && (
          <div className="w-full md:w-72 bg-[#111] border border-neutral-800 rounded-3xl p-4 shrink-0 overflow-y-auto max-h-48 md:max-h-full">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-neutral-500 mb-3 pb-2 border-b border-neutral-800">
              {text.directory}
            </h3>

            <div className="space-y-1.5">
              {contactList.map((contact) => (
                <button
                  key={contact.id}
                  onClick={() => selectContact(contact.id)}
                  className={`w-full text-left p-3 rounded-2xl flex items-center gap-3 transition-all ${
                    selectedContactId === contact.id
                      ? 'bg-neutral-800 border border-neutral-700 text-white'
                      : 'bg-neutral-900/50 text-neutral-400 hover:bg-neutral-900'
                  }`}
                >
                  <div className="w-8 h-8 rounded-xl bg-black flex items-center justify-center border border-neutral-800">
                    <User size={14} />
                  </div>

                  <div className="truncate">
                    <p className="text-xs font-black uppercase truncate">
                      {contact.name}
                    </p>
                    <p className="text-[9px] font-mono text-neutral-500">
                      {contact.label}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex-1 bg-[#111] border border-neutral-800 rounded-3xl flex flex-col overflow-hidden min-h-[55vh]">
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-neutral-600 opacity-60">
                <Globe size={44} className="mb-2" />
                <p className="text-xs font-mono uppercase tracking-widest">
                  {text.quiet}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMe = msg.sender_id === profile.userId;
                let roleColor = 'text-neutral-400';

                if (msg.sender_role === 'SUPER_ADMIN') {
                  roleColor = 'text-red-400';
                } else if (msg.sender_role === 'COACH') {
                  roleColor = 'text-amber-400';
                }

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      isMe ? 'items-end' : 'items-start'
                    } group relative`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 px-1">
                      <span className="text-[9px] font-black uppercase tracking-wider text-neutral-300">
                        {msg.sender_name}
                      </span>

                      <span className={`text-[8px] font-bold uppercase ${roleColor}`}>
                        [{msg.sender_role === 'SUPER_ADMIN' ? uiText("Admin", locale) : msg.sender_role}]
                      </span>

                      {isGodMode && !isMe && (
                        <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-1 ml-2">
                          <button
                            onClick={() => handleDeleteMessage(msg.id)}
                            className="text-neutral-500 hover:text-red-500"
                            title={text.deleteTitle}
                          >
                            <Trash2 size={12} />
                          </button>

                          <button
                            onClick={() =>
                              handleBanUser(msg.sender_id, msg.sender_name)
                            }
                            className="text-neutral-500 hover:text-red-500"
                            title={text.banTitle}
                          >
                            <Ban size={12} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div
                      className={`px-4 py-3 text-xs font-mono max-w-[85%] sm:max-w-[70%] leading-relaxed shadow-lg ${
                        isMe
                          ? 'text-black rounded-2xl rounded-tr-none font-bold'
                          : 'bg-neutral-900 text-neutral-100 rounded-2xl rounded-tl-none border border-neutral-800'
                      }`}
                      style={{
                        backgroundColor: isMe
                          ? isGodMode
                            ? '#3b82f6'
                            : brand
                          : undefined,
                      }}
                    >
                      {msg.message}
                    </div>
                  </div>
                );
              })
            )}

            <div ref={messagesEndRef} />
          </div>

          {triageNoticeText ? (
            <div role="status" data-testid="chat-triage-notice" data-tone={triageNotice.tone}
              className={`flex flex-wrap items-center justify-between gap-2 border-t px-4 py-3 text-xs ${triageNotice.tone === 'error' ? 'border-red-900/60 bg-red-950/40 text-red-100' : triageNotice.tone === 'warn' ? 'border-amber-900/60 bg-amber-950/40 text-amber-100' : 'border-emerald-900/60 bg-emerald-950/40 text-emerald-100'}`}>
              <span>{triageNoticeText}</span>
              <span className="flex gap-2">
                {triageNotice.retry ? (
                  <button type="button" onClick={() => { const retry = triageNotice.retry; setTriageNotice(null); void retry(); }}
                    className="min-h-11 rounded-xl border border-current px-3 font-bold">{text.markRetry}</button>
                ) : null}
                <button type="button" onClick={() => setTriageNotice(null)} aria-label={text.dismissNotice}
                  className="grid min-h-11 min-w-11 place-items-center rounded-xl"><X size={14} aria-hidden="true" /></button>
              </span>
            </div>
          ) : null}

          {triageActive ? (
            <div data-testid="chat-triage-banner" className="flex flex-wrap items-center justify-between gap-2 border-t border-neutral-800 bg-neutral-950 px-4 py-3 text-xs text-neutral-300">
              <p className="min-w-0 flex-1">{text.triageBanner(triageDraft.athleteName || contactList.find((c) => c.id === triageDraft.athleteUserId)?.name || '')}</p>
              <button type="button" onClick={discardTriageDraft} className="min-h-11 rounded-xl border border-neutral-700 px-3 font-bold text-neutral-200 hover:bg-white/5">
                {text.triageDiscard}
              </button>
            </div>
          ) : null}

          {triageActive && confirmStep ? (
            <div role="group" aria-labelledby="chat-triage-confirm-title" data-testid="chat-triage-confirm" data-status={confirmStep.status || 'CHECKING'}
              className="space-y-2 border-t border-neutral-800 bg-black/70 px-4 py-3 text-xs text-neutral-200">
              <p id="chat-triage-confirm-title" className="font-black uppercase tracking-widest text-white">{text.confirmTitle}</p>
              {confirmStep.phase === 'checking' ? (
                <p role="status" className="flex items-center gap-2 text-neutral-400"><Loader2 size={14} className="animate-spin" aria-hidden="true" />{text.checking}</p>
              ) : (
                <>
                  <p>{text.confirmText(triageDraft.athleteName || contactList.find((c) => c.id === triageDraft.athleteUserId)?.name || '')}</p>
                  <blockquote className="whitespace-pre-wrap break-words rounded-xl border border-neutral-800 bg-neutral-950 p-3 font-mono text-neutral-100">{newMessage.trim()}</blockquote>
                  {confirmStep.status === 'CHANGED' || confirmStep.status === 'RESOLVED' ? <p role="alert" className="text-amber-200">{text.confirmChanged}</p> : null}
                  {confirmStep.status === 'ERROR' ? <p role="alert" className="text-amber-200">{text.confirmCheckFailed}</p> : null}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" autoFocus onClick={() => void confirmSend()} disabled={sending || !realtimeReady} data-testid="chat-triage-confirm-send"
                      className="min-h-11 rounded-xl px-4 font-black disabled:opacity-40" style={{ backgroundColor: brand, color: 'var(--genesis-accent-ink)' }}>
                      {confirmStep.status === 'VALID' ? text.confirmSend : text.confirmSendUnmarked}
                    </button>
                    <button type="button" onClick={() => setConfirmStep(null)} className="min-h-11 rounded-xl border border-neutral-700 px-4 font-bold text-neutral-200 hover:bg-white/5">
                      {text.keepEditing}
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : null}

          {isBanned ? (
            <div className="p-4 bg-red-900/20 border-t border-red-900/50 text-center flex items-center justify-center gap-2">
              <AlertTriangle className="text-red-500" size={16} />
              <p className="text-xs font-black uppercase tracking-widest text-red-500">
                {text.banned}
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleSendMessage}
              className="p-4 bg-black/60 border-t border-neutral-800 flex gap-2 shrink-0"
            >
              <input
                type="text"
                aria-label={locale === 'en' ? uiText("Message", locale) : uiText("Mensaje", locale)}
                value={newMessage}
                onChange={(e) => { setNewMessage(e.target.value); if (confirmStep) setConfirmStep(null); }}
                placeholder={
                  !realtimeReady
                    ? text.connecting
                    : activeTab === 'PRIVATE'
                      ? text.directPlaceholder
                      : text.publish
                }
                maxLength={2000}
                className="flex-1 bg-[#161616] border border-neutral-800 rounded-2xl px-4 text-xs font-mono text-white outline-none focus:border-neutral-600 transition-colors"
                disabled={
                  !realtimeReady ||
                  (activeTab === 'PRIVATE' && !selectedContactId)
                }
              />

              <button
                type="submit"
                aria-label={locale === 'en' ? uiText("Send message", locale) : uiText("Enviar mensaje", locale)}
                disabled={
                  !realtimeReady ||
                  !newMessage.trim() ||
                  sending ||
                  confirmStep?.phase === 'checking' ||
                  (activeTab === 'PRIVATE' && !selectedContactId)
                }
                className="w-12 h-12 rounded-2xl flex items-center justify-center transition-all disabled:opacity-40 font-black"
                style={{ backgroundColor: brand, color: 'var(--genesis-accent-ink)' }}
              >
                {realtimeReady && !sending ? <Send size={16} /> : <Loader2 size={16} className="animate-spin" />}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
