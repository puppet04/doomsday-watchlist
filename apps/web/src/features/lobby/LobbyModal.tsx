import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Dices, KeyRound, Sparkles, X } from 'lucide-react';
import { generateRoomCode, sanitizeRoomCode } from '@doomsday/shared';
import { ApiClientError } from '../../api/httpClient';
import { useRoom } from '../../store/RoomContext';
import { Modal } from '../../components/ui/Modal';

function parseInviteInput(raw: string): {
  code?: string;
  inviteKey?: string;
  matchedUrl: boolean;
} {
  const trimmed = raw.trim();
  if (!trimmed) return { matchedUrl: false };
  const hasQueryHint = /(?:^|[?&#])(sala|room|convite|invite)=/i.test(trimmed);
  if (!hasQueryHint && !/^https?:\/\//i.test(trimmed)) {
    return { matchedUrl: false };
  }
  try {
    let params: URLSearchParams;
    if (/^https?:\/\//i.test(trimmed)) {
      params = new URL(trimmed).searchParams;
    } else {
      const qIndex = trimmed.indexOf('?');
      const queryPart =
        qIndex >= 0 ? trimmed.slice(qIndex + 1) : trimmed.replace(/^[#&]+/, '');
      params = new URLSearchParams(queryPart);
    }
    const code = sanitizeRoomCode(params.get('sala') ?? params.get('room') ?? '');
    const inviteKey = (params.get('convite') ?? params.get('invite') ?? '').trim();
    if (code || inviteKey) {
      return {
        code: code || undefined,
        inviteKey: inviteKey || undefined,
        matchedUrl: true,
      };
    }
  } catch {
    // ignore incomplete URL while user is editing
  }
  return { matchedUrl: false };
}

export function LobbyModal() {
  const {
    lobbyOpen,
    lobbyCancelable,
    lobbyInitialTab,
    lobbyPrefillCode,
    lobbyPrefillInviteKey,
    closeLobbyModal,
    checkingBackend,
    wakingBackend,
    backendReachable,
    recentRooms,
    removeRecentRoom,
    retryBackendCheck,
    createRoom,
    joinRoom,
    hasSavedRoomSession,
    reenterSavedRoom,
    enterSoloMode,
    room,
  } = useRoom();

  const [tab, setTab] = useState<'create' | 'join'>(lobbyInitialTab);
  const [nickname, setNickname] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [inviteKeyInput, setInviteKeyInput] = useState('');
  const [hostPin, setHostPin] = useState('');
  const [showJoinHostPin, setShowJoinHostPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [existingConflictCode, setExistingConflictCode] = useState<string | null>(null);

  useEffect(() => {
    if (!lobbyOpen) return;
    setTab(lobbyInitialTab);
    if (lobbyPrefillCode) {
      setRoomCode(lobbyPrefillCode);
    }
    setInviteKeyInput(lobbyPrefillInviteKey);
    setHostPin('');
    setShowJoinHostPin(false);
    setError(null);
    setExistingConflictCode(null);
  }, [lobbyInitialTab, lobbyOpen, lobbyPrefillCode, lobbyPrefillInviteKey]);

  if (!lobbyOpen) return null;

  const handleEnterConflictAsHost = async () => {
    if (!existingConflictCode) return;
    setError(null);
    const trimmedNick = nickname.trim();
    if (!trimmedNick) {
      setError('Digite seu apelido na call.');
      return;
    }
    const trimmedPin = hostPin.trim();
    if (trimmedPin.length > 0 && !/^\d{4,6}$/.test(trimmedPin)) {
      setError('O PIN do Host deve ter 4 a 6 dígitos numéricos.');
      return;
    }
    setSubmitting(true);
    try {
      await joinRoom({
        code: existingConflictCode,
        nickname: trimmedNick,
        ...(trimmedPin ? { hostPin: trimmedPin } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar na sala.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setExistingConflictCode(null);

    const trimmedNick = nickname.trim();
    if (!trimmedNick) {
      setError('Digite seu apelido na call.');
      return;
    }

    if (tab === 'create') {
      if (!/^\d{4,6}$/.test(hostPin.trim())) {
        setError('O PIN do Host deve ter 4 a 6 dígitos numéricos.');
        return;
      }
      const sanitized = sanitizeRoomCode(roomCode);
      setSubmitting(true);
      try {
        await createRoom({
          ...(sanitized ? { code: sanitized } : {}),
          nickname: trimmedNick,
          hostPin: hostPin.trim(),
        });
      } catch (err) {
        if (err instanceof ApiClientError && err.code === 'ROOM_ALREADY_EXISTS' && sanitized) {
          setExistingConflictCode(sanitized);
        }
        setError(err instanceof Error ? err.message : 'Erro ao criar sala.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const sanitized = sanitizeRoomCode(roomCode);
    if (!sanitized || sanitized.length < 2) {
      setError('Informe o código da sala (ex: SECRET-616).');
      return;
    }
    const trimmedPin = showJoinHostPin ? hostPin.trim() : '';
    if (trimmedPin.length > 0 && !/^\d{4,6}$/.test(trimmedPin)) {
      setError('O PIN do Host deve ter 4 a 6 dígitos numéricos (ou entre como convidado).');
      return;
    }
    const trimmedInvite = inviteKeyInput.trim();
    setSubmitting(true);
    try {
      await joinRoom({
        code: sanitized,
        nickname: trimmedNick,
        ...(trimmedPin ? { hostPin: trimmedPin } : {}),
        ...(trimmedInvite ? { inviteKey: trimmedInvite } : {}),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao entrar na sala.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={lobbyOpen}
      onClose={lobbyCancelable ? closeLobbyModal : undefined}
      hideCloseButton={!lobbyCancelable}
      maxWidthClass="max-w-md"
    >
      <div className="text-center mb-5">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-bold uppercase tracking-widest mb-3">
          <span
            className={`w-2 h-2 rounded-full ${
              backendReachable || checkingBackend ? 'bg-crimson-400 animate-pulse' : 'bg-sky-400'
            }`}
          />
          {backendReachable
            ? 'Sincronização ao Vivo'
            : wakingBackend
              ? 'Acordando servidor (30–50s)...'
              : checkingBackend
                ? 'Conectando ao servidor...'
                : 'Servidor Indisponível'}
        </div>
        {wakingBackend && (
          <p className="text-[11px] text-rose-200/90 mb-2">
            O servidor gratuito hiberna após inatividade e está iniciando agora — aguarde alguns
            segundos.
          </p>
        )}

        {/* Render h1 only when no active room Hero is on screen to guarantee strictly single <h1> */}
        {!room ? (
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white">
            Maratona Secret Wars
          </h1>
        ) : (
          <h2 className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-wide text-white">
            Trocar Sala
          </h2>
        )}
        <p className="text-xs sm:text-sm text-zinc-400 mt-1">
          Crie uma sala como Host para comandar a call ou entre usando o link de convite privado.
        </p>
      </div>

      {/* Role tablist for Create / Join */}
      <div
        role="tablist"
        aria-label="Modo de entrada"
        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-obsidian-950 border border-zinc-800 mb-5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'create'}
          onClick={() => {
            setTab('create');
            setHostPin('');
            setShowJoinHostPin(false);
            setError(null);
            setExistingConflictCode(null);
          }}
          className={`py-2 rounded-lg text-xs font-bold uppercase tracking-wider transition cursor-pointer ${
            tab === 'create'
              ? 'bg-rose-600 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          Criar Sala
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'join'}
          onClick={() => {
            setTab('join');
            setHostPin('');
            setShowJoinHostPin(false);
            setError(null);
            setExistingConflictCode(null);
          }}
          className={`py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition cursor-pointer ${
            tab === 'join'
              ? 'bg-rose-600 text-white'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          Entrar na Sala
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="lobby-nickname"
            className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1.5"
          >
            Seu Apelido na Call
          </label>
          <input
            id="lobby-nickname"
            type="text"
            maxLength={40}
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            placeholder="Ex: Victor, Stark, Wanda..."
            className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-white text-sm placeholder-zinc-500"
          />
        </div>

        <div>
          <label
            htmlFor="lobby-room-code"
            className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1.5"
          >
            Código da Sala {tab === 'create' && <span className="text-zinc-500">(opcional)</span>}
          </label>
          <div className="flex gap-2">
            <input
              id="lobby-room-code"
              type="text"
              maxLength={tab === 'join' ? 256 : 16}
              value={roomCode}
              onChange={(e) => {
                const raw = e.target.value;
                if (tab === 'join') {
                  const parsed = parseInviteInput(raw);
                  if (parsed.matchedUrl) {
                    if (parsed.code) setRoomCode(parsed.code);
                    if (parsed.inviteKey) setInviteKeyInput(parsed.inviteKey);
                    setExistingConflictCode(null);
                    return;
                  }
                }
                setRoomCode(raw.toUpperCase().slice(0, 16));
                setExistingConflictCode(null);
              }}
              placeholder="Ex: SECRET-616"
              className="flex-1 min-w-0 px-4 py-3 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-rose-200 font-display tracking-widest uppercase text-base placeholder-zinc-500"
            />
            {tab === 'create' && (
              <button
                type="button"
                onClick={() => {
                  setRoomCode(generateRoomCode());
                  setExistingConflictCode(null);
                }}
                title="Gerar código aleatório"
                className="inline-flex items-center gap-1.5 px-3 py-3 rounded-xl bg-obsidian-900 hover:bg-obsidian-700 border border-zinc-700 text-zinc-300 text-xs font-semibold transition cursor-pointer shrink-0"
              >
                <Dices className="w-4 h-4" />
                Gerar
              </button>
            )}
          </div>
        </div>

        {tab === 'join' && (
          <div>
            <label
              htmlFor="lobby-invite-key"
              className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1.5"
            >
              <KeyRound className="w-3.5 h-3.5 text-rose-400" />
              Chave de Convite <span className="text-zinc-500">(opcional)</span>
            </label>
            <input
              id="lobby-invite-key"
              type="text"
              maxLength={256}
              value={inviteKeyInput}
              onChange={(e) => {
                const raw = e.target.value;
                const parsed = parseInviteInput(raw);
                if (parsed.matchedUrl) {
                  if (parsed.code) setRoomCode(parsed.code);
                  setInviteKeyInput(parsed.inviteKey ?? '');
                } else {
                  setInviteKeyInput(raw.trim());
                }
              }}
              placeholder="Cole o link ou chave de acesso"
              className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-white font-mono text-xs placeholder-zinc-500 placeholder:font-sans placeholder:text-sm"
            />
            {inviteKeyInput.trim().length > 0 && (
              <div className="inline-flex items-center gap-1.5 mt-1.5 px-2.5 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                Convite validado pelo link
              </div>
            )}
            <div className="mt-2">
              <button
                type="button"
                onClick={() => {
                  setShowJoinHostPin((prev) => !prev);
                  setHostPin('');
                }}
                className="text-[11px] text-zinc-400 hover:text-rose-200 underline underline-offset-2 transition cursor-pointer text-left"
              >
                {showJoinHostPin
                  ? 'Cancelar entrada com PIN — entrar como convidado'
                  : 'Sou o criador da sala (recuperar Modo Host com PIN)'}
              </button>
            </div>
          </div>
        )}

        {(tab === 'create' || showJoinHostPin) && (
          <div>
            <label
              htmlFor="lobby-pin"
              className="block text-xs font-semibold uppercase tracking-wider text-zinc-300 mb-1.5"
            >
              {tab === 'create'
                ? 'PIN do Host (4 a 6 dígitos)'
                : 'PIN do Host (recuperação)'}
            </label>
            <input
              id="lobby-pin"
              type="password"
              inputMode="numeric"
              autoComplete={tab === 'create' ? 'new-password' : 'off'}
              maxLength={6}
              value={hostPin}
              onChange={(e) => setHostPin(e.target.value)}
              placeholder={tab === 'create' ? 'Ex: 2027' : 'Digite o PIN definido ao criar a sala'}
              className="w-full px-4 py-3 rounded-xl bg-obsidian-950 border border-zinc-700 focus:border-crimson-400 focus:outline-none text-white tracking-[0.3em] text-sm placeholder-zinc-500 placeholder:tracking-normal"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              {tab === 'create'
                ? 'Validado com segurança no servidor para controlar votações, sessão de play e progresso.'
                : 'Só use se você for o criador da sala. Quem entra pelo link participa automaticamente como convidado.'}
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="text-xs text-red-400 font-medium bg-red-500/10 border border-red-500/30 rounded-lg px-3 py-2 space-y-2"
          >
            <p>{error}</p>
            {tab === 'create' && existingConflictCode && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleEnterConflictAsHost()}
                className="w-full py-2 px-3 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/45 text-rose-200 font-semibold text-xs transition cursor-pointer disabled:opacity-50"
              >
                Entrar na sala {existingConflictCode} como Host
              </button>
            )}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting || (!checkingBackend && !backendReachable)}
          className="w-full py-3.5 rounded-xl bg-rose-600 hover:bg-crimson-400 disabled:opacity-50 disabled:cursor-not-allowed text-white font-display text-lg font-bold uppercase tracking-wider transition shadow-lg shadow-rose-950/60 cursor-pointer"
        >
          {submitting
            ? 'Conectando...'
            : tab === 'create'
              ? 'Criar Sala'
              : 'Entrar na Sala'}
        </button>
      </form>

      {tab === 'join' && backendReachable && recentRooms.length > 0 && (
        <div className="mt-4 pt-4 border-t border-zinc-800/80 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-300">
              Suas salas recentes
            </span>
            <span className="text-[11px] text-zinc-500">Salvas só neste navegador</span>
          </div>

          <div className="max-h-40 overflow-y-auto space-y-1.5 pr-0.5">
            {recentRooms.map((item) => {
              const isSelected = sanitizeRoomCode(roomCode) === item.code;
              const hasSaved = hasSavedRoomSession(item.code);
              return (
                <div key={item.code} className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={async () => {
                      setError(null);
                      setExistingConflictCode(null);
                      if (hasSaved) {
                        setSubmitting(true);
                        try {
                          const ok = await reenterSavedRoom(item.code);
                          if (ok) return;
                        } finally {
                          setSubmitting(false);
                        }
                      }
                      setRoomCode(item.code);
                    }}
                    className={`flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-left transition cursor-pointer disabled:opacity-60 ${
                      isSelected
                        ? 'bg-rose-500/15 border-crimson-400/60'
                        : 'bg-obsidian-950/90 hover:bg-obsidian-700/70 border-zinc-800'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-display text-sm font-bold tracking-wider text-rose-200 truncate">
                          {item.code}
                        </span>
                        {item.isHost && (
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-200/15 border border-slate-300/35 text-slate-200">
                            Host
                          </span>
                        )}
                        {hasSaved && (
                          <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-200">
                            Reentrar
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 truncate">
                        {item.nickname}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => removeRecentRoom(item.code)}
                    aria-label={`Remover ${item.code} do histórico`}
                    title="Remover do histórico"
                    className="shrink-0 p-2 rounded-xl bg-obsidian-950/90 hover:bg-obsidian-700 border border-zinc-800 text-zinc-400 hover:text-red-300 transition cursor-pointer disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {!checkingBackend && !backendReachable && (
        <div className="mt-4 pt-4 border-t border-zinc-800/80">
          <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-400/35 text-sky-100 text-xs space-y-2">
            <p>
              O servidor multiplayer não respondeu ainda (pode estar acordando ou offline). Tente
              novamente ou continue no <strong>Modo Solo / Demo</strong>.
            </p>
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                onClick={() => void retryBackendCheck()}
                className="w-full py-2 px-3 rounded-lg bg-zinc-800/90 hover:bg-zinc-700 text-rose-200 font-semibold text-xs transition cursor-pointer"
              >
                Tentar conectar novamente
              </button>
              <button
                type="button"
                onClick={() => enterSoloMode(nickname)}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg bg-slate-200 hover:bg-white text-obsidian-950 font-bold uppercase tracking-wider text-xs transition cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                Continuar no Modo Solo / Demo
              </button>
            </div>
          </div>
        </div>
      )}

      {lobbyCancelable && (
        <div className="mt-3 flex justify-end">
          <button
            type="button"
            onClick={closeLobbyModal}
            className="text-[11px] text-zinc-400 hover:text-white cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}
    </Modal>
  );
}
