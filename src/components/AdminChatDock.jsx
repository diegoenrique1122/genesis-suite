import { useEffect, useRef, useState } from 'react';
import { Maximize2, MessageSquare, Minus, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useLocale } from '../contexts/LocaleContext';
import Chat from '../pages/Chat';

export default function AdminChatDock() {
  const [opened, setOpened] = useState(false);
  const [mounted, setMounted] = useState(false);
  const trigger = useRef(null);
  const panel = useRef(null);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const copy = (es, en) => locale === 'en' ? en : es;
  const minimize = () => { setOpened(false); trigger.current?.focus(); };
  useEffect(() => { if (opened) panel.current?.focus(); }, [opened]);
  return <aside className="admin-chat-dock" aria-label={copy('Mensajería', 'Messaging')}>
    {mounted && <section ref={panel} tabIndex={-1} hidden={!opened} className="admin-chat-dock__panel" aria-label={copy('Conversaciones', 'Conversations')}
      onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); minimize(); } }}>
      <header className="admin-chat-dock__header">
        <strong>{copy('Conversaciones', 'Conversations')}</strong>
        <div>
          <button type="button" aria-label={copy('Abrir chat completo', 'Open full chat')} onClick={() => navigate('/chat')}><Maximize2 size={16}/></button>
          <button type="button" aria-label={copy('Minimizar chat', 'Minimize chat')} onClick={minimize}><Minus size={18}/></button>
          <button type="button" aria-label={copy('Cerrar chat', 'Close chat')} onClick={() => { minimize(); setMounted(false); }}><X size={18}/></button>
        </div>
      </header>
      <Chat embedded />
    </section>}
    <button ref={trigger} type="button" className="admin-chat-dock__trigger" aria-expanded={opened}
      onClick={() => { setMounted(true); setOpened(value => !value); }}>
      <MessageSquare size={19}/>{copy('Mensajes', 'Messages')}
    </button>
  </aside>;
}
