import React, { useEffect, useRef, useState } from 'react';
import { callGas } from '../services/gasBridge';
import type { AiAgentAskResult, AiAgentChatMessage } from '../types/fms';

interface AiAgentWidgetProps {
  isAdmin: boolean;
  userName: string;
  onOpenAdminOps: () => void;
}

const CHAT_STORAGE_KEY = 'fms_ai_chat_history_v1';
const MAX_STORED_MESSAGES = 20;

const QUICK_PROMPTS: string[] = [
  'Tiket portal mana yang paling lama belum selesai?',
  'Ringkas laporan harian & operan shift aktif bulan ini',
  'Siapa teknisi yang dinas hari ini?',
  'Cek temuan abnormal ceklis & status listrik Chiller',
  'Analisa pemakaian Air PDAM, Listrik PLN & Tangki Solar',
  'Sparepart apa yang stoknya menipis atau habis?',
];

function nowTimeLabel(): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

function readActiveMonthValue(): string {
  try {
    const el = document.getElementById('monthPick') as HTMLInputElement | HTMLSelectElement | null;
    const val = String(el?.value || '').trim();
    if (/^\d{4}-\d{2}$/.test(val)) return val;
  } catch {
    // ignore DOM errors
  }
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function loadSavedMessages(): AiAgentChatMessage[] {
  try {
    const raw = sessionStorage.getItem(CHAT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(-MAX_STORED_MESSAGES).filter((m) => m && typeof m.text === 'string');
  } catch {
    return [];
  }
}

function saveMessages(list: AiAgentChatMessage[]): void {
  try {
    sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(list.slice(-MAX_STORED_MESSAGES)));
  } catch {
    // ignore storage quota errors
  }
}

function renderInlineFormatting(line: string, keyPrefix: string): React.ReactNode[] {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return <strong key={`${keyPrefix}-b-${idx}`}>{tok.slice(2, -2)}</strong>;
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code key={`${keyPrefix}-c-${idx}`} className="fms-ai-code">
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={`${keyPrefix}-t-${idx}`}>{tok}</React.Fragment>;
  });
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((rawLine, idx) => {
    const line = rawLine.trimEnd();
    if (!line.trim()) {
      return <div key={`sp-${idx}`} className="fms-ai-gap" />;
    }
    const headingMatch = line.match(/^#{1,4}\s+(.+)$/);
    if (headingMatch) {
      return (
        <div key={`hd-${idx}`} className="fms-ai-heading">
          {renderInlineFormatting(headingMatch[1], `hd-${idx}`)}
        </div>
      );
    }
    const bulletMatch = line.match(/^\s*([*-]|•)\s+(.+)$/);
    if (bulletMatch) {
      return (
        <div key={`li-${idx}`} className="fms-ai-bullet">
          <span className="fms-ai-dot-bullet" aria-hidden="true">
            •
          </span>
          <span>{renderInlineFormatting(bulletMatch[2], `li-${idx}`)}</span>
        </div>
      );
    }
    return (
      <div key={`ln-${idx}`} className="fms-ai-line">
        {renderInlineFormatting(line, `ln-${idx}`)}
      </div>
    );
  });
}

const AiAgentWidget: React.FC<AiAgentWidgetProps> = ({ isAdmin, userName, onOpenAdminOps }) => {
  const [open, setOpen] = useState<boolean>(false);
  const [messages, setMessages] = useState<AiAgentChatMessage[]>(() => loadSavedMessages());
  const [input, setInput] = useState<string>('');
  const [sending, setSending] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string>('');
  const [remainingHour, setRemainingHour] = useState<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    saveMessages(messages);
  }, [messages]);

  useEffect(() => {
    if (!open) return;
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [open, messages, sending]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => textareaRef.current?.focus(), 80);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || sending) return;

    const historyPayload = messages
      .filter((m) => !m.isError)
      .slice(-6)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: AiAgentChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      time: nowTimeLabel(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setSending(true);

    try {
      const res = await callGas<AiAgentAskResult>('askFmsAiAgent', {
        question,
        month: readActiveMonthValue(),
        history: historyPayload,
      });

      if (res && res.ok && res.answer) {
        if (typeof res.remainingQuotaHour === 'number') {
          setRemainingHour(res.remainingQuotaHour);
        }
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'model',
            text: res.answer || '',
            time: nowTimeLabel(),
            sources: Array.isArray(res.sourcesUsed) ? res.sourcesUsed : [],
            model: res.model,
          },
        ]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'model',
            text: res?.error || 'Asisten AI belum bisa menjawab saat ini.',
            time: nowTimeLabel(),
            isError: true,
            code: res?.code,
          },
        ]);
      }
    } catch (err) {
      const rawErr = err instanceof Error ? err.message : String(err);
      const needsDeploy = rawErr.includes('tidak dikenal') || rawErr.includes('askFmsAiAgent');
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'model',
          text: needsDeploy
            ? 'Backend Google Apps Script belum diperbarui ke Rev.31. Silakan copy-paste backend/Code.gs ke Apps Script lalu Deploy → New version.'
            : rawErr || 'Terjadi gangguan koneksi ke server Apps Script.',
          time: nowTimeLabel(),
          isError: true,
          code: needsDeploy ? 'UPGRADE_BACKEND' : 'NETWORK',
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleReset = () => {
    setMessages([]);
    try {
      sessionStorage.removeItem(CHAT_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleCopy = async (msg: AiAgentChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId((cur) => (cur === msg.id ? '' : cur)), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendQuestion(input);
    }
  };

  const activeMonth = open ? readActiveMonthValue() : '';

  return (
    <>
      {!open && (
        <button
          id="fms-ai-fab"
          type="button"
          className={isAdmin ? 'with-admin-fab' : ''}
          aria-label="Buka Asisten AI FMS"
          title="Asisten AI FMS · Tanya data operasional live (Read-Only)"
          onClick={() => setOpen(true)}
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
            <path d="M19 3v3" />
            <path d="M20.5 4.5h-3" />
            <path d="M5 18v2" />
            <path d="M6 19H4" />
          </svg>
          <span>AI FMS</span>
        </button>
      )}

      {open && (
        <aside className="fms-ai-panel" role="dialog" aria-label="Asisten AI FMS MHKN">
          <div className="fms-ai-header">
            <div className="fms-ai-title-wrap">
              <div className="fms-ai-avatar" aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" />
                </svg>
              </div>
              <div>
                <div className="fms-ai-title">Asisten AI FMS</div>
                <div className="fms-ai-sub">
                  Read-Only · Data Live {activeMonth}
                  {remainingHour !== null ? ` · Sisa ${remainingHour}/jam` : ''}
                </div>
              </div>
            </div>
            <div className="fms-ai-header-actions">
              {messages.length > 0 && (
                <button
                  type="button"
                  className="fms-ai-icon-btn"
                  title="Mulai obrolan baru"
                  onClick={handleReset}
                  disabled={sending}
                >
                  Reset
                </button>
              )}
              {isAdmin && (
                <button
                  type="button"
                  className="fms-ai-icon-btn"
                  title="Atur Gemini API Key & model di Admin Ops"
                  onClick={() => {
                    setOpen(false);
                    onOpenAdminOps();
                  }}
                >
                  Atur
                </button>
              )}
              <button
                type="button"
                className="fms-ai-icon-btn fms-ai-close"
                aria-label="Tutup Asisten AI"
                onClick={() => setOpen(false)}
              >
                ✕
              </button>
            </div>
          </div>

          <div ref={scrollRef} className="fms-ai-body">
            {messages.length === 0 ? (
              <div className="fms-ai-welcome">
                <p>
                  Halo <strong>{userName || 'Tim FMS'}</strong>! Tanya apa saja tentang data operasional live
                  (Portal, Laporan Harian, Ceklis, Chiller, PDAM, PLN, Solar, Shift, PPM, Biomedis, Stok &amp; SPO).
                </p>
                <div className="fms-ai-quick-label">Contoh pertanyaan cepat:</div>
                <div className="fms-ai-quick-list">
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="fms-ai-quick-btn"
                      onClick={() => void sendQuestion(q)}
                      disabled={sending}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`fms-ai-msg ${msg.role === 'user' ? 'user' : 'model'}${msg.isError ? ' error' : ''}`}
                >
                  <div className="fms-ai-bubble">
                    {msg.role === 'user' ? msg.text : renderFormattedText(msg.text)}
                    {msg.isError && isAdmin && (msg.code === 'NO_API_KEY' || msg.code === 'INVALID_KEY' || msg.code === 'DISABLED') && (
                      <div style={{ marginTop: 8 }}>
                        <button
                          type="button"
                          className="fms-ai-inline-cta"
                          onClick={() => {
                            setOpen(false);
                            onOpenAdminOps();
                          }}
                        >
                          Buka Pengaturan AI (Admin Ops) →
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="fms-ai-meta">
                    <span>{msg.time}</span>
                    {msg.sources && msg.sources.length > 0 && (
                      <span className="fms-ai-sources">{msg.sources.join(' · ')}</span>
                    )}
                    {msg.role === 'model' && !msg.isError && (
                      <button type="button" className="fms-ai-copy" onClick={() => void handleCopy(msg)}>
                        {copiedId === msg.id ? 'Tersalin' : 'Salin'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}

            {sending && (
              <div className="fms-ai-msg model">
                <div className="fms-ai-bubble fms-ai-typing" role="status" aria-live="polite">
                  <span className="fms-ai-dots">
                    <i />
                    <i />
                    <i />
                  </span>
                  <span>Membaca data live &amp; menganalisa...</span>
                </div>
              </div>
            )}
          </div>

          <form className="fms-ai-footer" onSubmit={handleSubmit}>
            <textarea
              ref={textareaRef}
              className="fms-ai-input"
              rows={1}
              maxLength={600}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder="Tanya tiket portal, PDAM, solar, shift, stok..."
              disabled={sending}
              aria-label="Ketik pertanyaan untuk Asisten AI FMS"
            />
            <button
              type="submit"
              className="fms-ai-send"
              disabled={sending || !input.trim()}
              aria-label="Kirim pertanyaan"
            >
              Kirim
            </button>
          </form>
        </aside>
      )}
    </>
  );
};

export default AiAgentWidget;
