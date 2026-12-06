import { uiText } from '../i18n/interfaceText.js';
import { useCallback, useState } from 'react';
import { Check, Copy, Loader2, Send, UserPlus, X } from 'lucide-react';
import { supabase } from '../supabaseClient';
import { useLocale } from '../contexts/LocaleContext';
import { getSellableAthletePlans } from '../core/plans/planDefinitions.js';

// «Invitar atleta» (F1.4). El coach crea una invitación nominal (correo + paquete), comparte el enlace por su propio canal
// y consulta o revoca sus invitaciones. El servidor valida autoridad, paquete, correo y duplicados; aquí solo se muestra.
// El código se recibe UNA vez al crear y solo vive en el estado de este componente hasta que el coach lo cierra.
const PACKAGES = {
  IGNICION: { es: 'Ignición', en: 'Ignition' },
  EVOLUCION: { es: 'Evolución', en: 'Evolution' },
  ELITE: { es: 'Élite', en: 'Elite' },
};

const STATUS_LABEL = {
  PENDING: { es: 'Pendiente', en: 'Pending', tone: 'text-amber-400 border-amber-500/30 bg-amber-500/10' },
  ACCEPTED: { es: 'Aceptada', en: 'Accepted', tone: 'text-green-400 border-green-500/30 bg-green-500/10' },
  REVOKED: { es: 'Revocada', en: 'Revoked', tone: 'text-neutral-400 border-neutral-600 bg-neutral-800' },
  EXPIRED: { es: 'Caducada', en: 'Expired', tone: 'text-red-400 border-red-500/30 bg-red-500/10' },
};

const ERROR_TEXT = {
  GENESIS_INVITE_INVALID_EMAIL: ['Escribe un correo válido.', 'Enter a valid email.'],
  GENESIS_INVITE_INVALID_PACKAGE_TIER: ['Elige un paquete válido.', 'Choose a valid package.'],
  GENESIS_INVITE_PACKAGE_NOT_AUTHORIZED: ['Tu plan no permite invitar a ese paquete.', 'Your plan does not allow that package.'],
  GENESIS_INVITE_DUPLICATE_PENDING: ['Ya hay una invitación pendiente para ese correo. Revócala para crear otra.', 'There is already a pending invitation for that email. Revoke it to create another.'],
  GENESIS_INVITE_NOT_FOUND: ['La invitación no existe.', 'The invitation does not exist.'],
  GENESIS_INVITE_NOT_REVOCABLE: ['Esa invitación ya no se puede revocar.', 'That invitation can no longer be revoked.'],
  GENESIS_INVITE_ACTOR_FORBIDDEN: ['Solo un coach activo puede invitar atletas.', 'Only an active coach can invite athletes.'],
};

const errorMessage = (error, copy) => {
  const known = (error?.message ?? '').match(/GENESIS_INVITE_[A-Z_]+/)?.[0];
  const pair = ERROR_TEXT[known];
  return pair ? copy(pair[0], pair[1]) : copy('No se pudo completar la operación. Intenta de nuevo.', 'The operation could not be completed. Try again.');
};

export default function CoachInvitations({ coachPlan = null }) {
  const { locale } = useLocale();
  const copy = useCallback((es, en) => (locale === 'en' ? en : es), [locale]);
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [tier, setTier] = useState('IGNICION');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [list, setList] = useState([]);
  const [listError, setListError] = useState('');
  const [created, setCreated] = useState(null); // { id, code, link, email, tier, expires_at } — solo en memoria
  const [copied, setCopied] = useState(false);

  // Solo los planes que el coach puede vender (F0): Ignición -> IGN; Evolución -> IGN/EVO; Élite -> todos. El servidor lo vuelve a comprobar.
  const allowed = getSellableAthletePlans(coachPlan);

  const reload = useCallback(async () => {
    const { data, error: listErr } = await supabase.rpc('genesis_coach_list_athlete_invitations');
    if (listErr) {
      setListError(errorMessage(listErr, copy));
      return;
    }
    setListError('');
    setList(Array.isArray(data) ? data : []);
  }, [copy]);

  const handleToggle = () => {
    if (!open) void reload();
    setOpen((v) => !v);
  };

  const handleCreate = async (event) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setCreated(null);
    try {
      const { data, error: createErr } = await supabase.rpc('genesis_coach_create_athlete_invitation', { p_email: email, p_package_tier: tier });
      if (createErr) {
        setError(errorMessage(createErr, copy));
        return;
      }
      setCreated({
        id: data.id,
        code: data.code,
        link: `${window.location.origin}/register/athlete?invite=${encodeURIComponent(data.code)}`,
        email: data.invited_email,
        tier: data.package_tier,
        expires_at: data.expires_at,
      });
      setEmail('');
      setCopied(false);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (id) => {
    if (busy) return;
    if (!window.confirm(copy('¿Revocar esta invitación? El enlace dejará de funcionar.', 'Revoke this invitation? The link will stop working.'))) return;
    setBusy(true);
    setError('');
    try {
      const { error: revokeErr } = await supabase.rpc('genesis_coach_revoke_athlete_invitation', { p_invitation_id: id });
      if (revokeErr) setError(errorMessage(revokeErr, copy));
      if (created?.id === id) setCreated(null);
      await reload();
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  const fmt = (iso) => (iso ? new Intl.DateTimeFormat(locale === 'en' ? 'en-US' : 'es-US', { dateStyle: 'medium' }).format(new Date(iso)) : '');

  return (
    <section data-testid="coach-invitations" className="rounded-3xl border border-neutral-800 bg-[#111] p-5">
      <button
        type="button"
        data-testid="invite-toggle"
        onClick={handleToggle}
        className="flex w-full items-center justify-between gap-4 text-left"
        aria-expanded={open}
      >
        <span className="flex items-center gap-4">
          <span className="genesis-metric__icon" aria-hidden="true"><UserPlus size={20} /></span>
          <span>
            <span className="block text-sm font-bold text-white">{copy('Invitar atleta', 'Invite athlete')}</span>
            <span className="mt-1 block text-xs leading-relaxed text-neutral-400">
              {copy('Invitación personal de un solo uso, ligada al correo del atleta y válida por 7 días.', 'Personal single-use invitation tied to the athlete email, valid for 7 days.')}
            </span>
          </span>
        </span>
        <span className="text-[10px] font-black uppercase tracking-widest text-neutral-500">{open ? copy('Cerrar', 'Close') : copy('Abrir', 'Open')}</span>
      </button>

      {open && (
        <div className="mt-5 space-y-5">
          <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase text-neutral-500">{copy('Correo del atleta', 'Athlete email')}</span>
              <input
                data-testid="invite-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={uiText("atleta@correo.com", locale)}
                className="w-full rounded-xl border border-neutral-800 bg-black px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-[10px] font-bold uppercase text-neutral-500">{copy('Paquete', 'Package')}</span>
              <select
                data-testid="invite-tier"
                value={tier}
                onChange={(e) => setTier(e.target.value)}
                className="w-full rounded-xl border border-neutral-800 bg-black px-3 py-2.5 text-sm text-white outline-none focus:border-amber-500"
              >
                {allowed.map((p) => <option key={p} value={p}>{PACKAGES[p][locale === 'en' ? 'en' : 'es']}</option>)}
              </select>
            </label>
            <button
              type="submit"
              data-testid="invite-create"
              disabled={busy}
              className="flex items-center justify-center gap-2 self-end rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-black uppercase tracking-widest text-black disabled:opacity-50"
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
              {copy('Crear invitación', 'Create invitation')}
            </button>
          </form>

          {error && <p data-testid="invite-error" role="alert" className="text-xs text-red-400">{error}</p>}

          {created && (
            <div data-testid="invite-created" className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4">
              <p className="text-xs genesis-text-warning">
                {copy(
                  `Comparte este enlace por tu propio canal con ${created.email}. Solo se muestra ahora: si lo pierdes, revoca la invitación y crea otra. Vence el ${fmt(created.expires_at)}.`,
                  `Share this link through your own channel with ${created.email}. It is shown only now: if you lose it, revoke the invitation and create another. Expires ${fmt(created.expires_at)}.`
                )}
              </p>
              <div className="mt-3 flex items-center gap-2">
                <input
                  data-testid="invite-link"
                  readOnly
                  value={created.link}
                  onFocus={(e) => e.target.select()}
                  className="min-w-0 flex-1 rounded-xl border border-neutral-800 bg-black px-3 py-2 font-mono text-[11px] text-neutral-300"
                />
                <button type="button" data-testid="invite-copy" onClick={handleCopy} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-300" aria-label={copy('Copiar enlace', 'Copy link')}>
                  {copied ? <Check size={14} className="text-green-500" /> : <Copy size={14} />}
                </button>
                <button type="button" data-testid="invite-dismiss" onClick={() => setCreated(null)} className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-neutral-700 bg-neutral-900 text-neutral-300" aria-label={copy('Ocultar enlace', 'Hide link')}>
                  <X size={14} />
                </button>
              </div>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-[10px] font-black uppercase tracking-widest text-neutral-500">{copy('Mis invitaciones', 'My invitations')}</h3>
            {listError && <p className="text-xs text-red-400">{listError}</p>}
            {list.length === 0 && !listError ? (
              <p data-testid="invite-empty" className="text-xs text-neutral-500">{copy('Aún no has creado invitaciones.', 'You have not created invitations yet.')}</p>
            ) : (
              <ul data-testid="invite-list" className="space-y-2">
                {list.map((item) => {
                  const st = STATUS_LABEL[item.status] ?? STATUS_LABEL.REVOKED;
                  return (
                    <li key={item.id} data-testid="invite-row" data-status={item.status} data-email={item.invited_email} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-neutral-800 bg-neutral-950/70 p-3">
                      <div className="min-w-0">
                        <p className="truncate font-mono text-xs text-white">{item.invited_email}</p>
                        <p className="mt-1 text-[10px] text-neutral-500">
                          {PACKAGES[item.package_tier]?.[locale === 'en' ? 'en' : 'es'] ?? item.package_tier} · {item.status === 'ACCEPTED' ? `${copy('aceptada el', 'accepted')} ${fmt(item.accepted_at)}` : `${copy('vence el', 'expires')} ${fmt(item.expires_at)}`}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span data-testid="invite-status" className={`rounded-full border px-3 py-1 text-[9px] font-black uppercase tracking-widest ${st.tone}`}>{st[locale === 'en' ? 'en' : 'es']}</span>
                        {item.status === 'PENDING' && (
                          <button type="button" data-testid="invite-revoke" disabled={busy} onClick={() => handleRevoke(item.id)} className="text-[10px] font-black uppercase tracking-widest text-red-400 hover:text-red-300 disabled:opacity-50">
                            {copy('Revocar', 'Revoke')}
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
